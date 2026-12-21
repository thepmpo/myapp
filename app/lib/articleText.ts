import type { RootContent } from "mdast";
import remarkParse from "remark-parse";
import { unified } from "unified";

const markdown = unified().use(remarkParse);
const summaryHeading = /^(?:핵심\s*요약|(?:세|3)\s*줄\s*요약|한눈에\s*보기|요약|TL;?DR)\s*(?:[:：(].*)?$/iu;
const faqHeading = /^(?:FAQ|Q\s*&\s*A|자주\s*묻는\s*질문|질문\s*(?:과|&|·)\s*답변)\s*(?:[:：(].*)?$/iu;
const questionPrefix = /^(?:Q\d*|질문)\s*[.:：)]\s*/iu;
const answerPrefix = /^(?:A\d*|답변)\s*[.:：)]\s*/iu;

type TextNode = { type: string; value?: string; children?: readonly TextNode[] };
type FaqItem = { question: string; answer: string };

function textOf(node: TextNode): string {
  if (node.type === "break") return "\n";
  if (node.type === "image" || node.type === "imageReference") return " ";
  if (node.type === "code" || node.type === "definition") return "";
  if (node.type === "html") return (node.value ?? "").replace(/<!--[^]*?-->|<[^>]*>/g, "");
  const separator = ["list", "listItem", "blockquote"].includes(node.type) ? "\n" : "";
  return node.children?.map(textOf).join(separator) ?? node.value ?? "";
}

function parse(content: string) {
  return markdown.parse(content.replace(/\+\+([^+\n]+)\+\+|==([^=\n]+)==/g, (_, underline, highlight) => underline ?? highlight)).children;
}

function clean(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function truncate(text: string, limit: number) {
  const characters = Array.from(text);
  return characters.length > limit ? `${characters.slice(0, limit - 1).join("").trimEnd()}…` : text;
}

function prose(blocks: RootContent[]): string[] {
  return blocks.flatMap((block) => {
    if (block.type === "list") return block.children.map((item) => clean(textOf(item)));
    if (block.type === "paragraph" || block.type === "blockquote") return [clean(textOf(block))];
    return [];
  }).filter(Boolean);
}

export function excerpt(content: string | null | undefined, limit: number) {
  const blocks = parse(content ?? "");
  const paragraphs = prose(blocks);
  return truncate(paragraphs.join(" ") || clean(blocks.map(textOf).join(" ")), limit);
}

function section(blocks: RootContent[], index: number) {
  const heading = blocks[index];
  if (heading?.type !== "heading") return [];
  const end = blocks.findIndex((block, i) => i > index && block.type === "heading" && block.depth <= heading.depth);
  return blocks.slice(index + 1, end < 0 ? undefined : end);
}

function faqPairs(blocks: RootContent[]) {
  const pairs = new Map<string, FaqItem>();
  let faqDepth = 0;
  let question = "";
  let answers: string[] = [];
  let accepting = false;

  function finish() {
    if (question && answers.length) pairs.set(question, { question, answer: clean(answers.join(" ")) });
    question = "";
    answers = [];
    accepting = false;
  }

  for (const block of blocks) {
    if (block.type === "code" || block.type === "html") continue;
    const lines = textOf(block).split("\n").map(clean).filter(Boolean);
    if (block.type === "heading") {
      if (faqDepth && block.depth <= faqDepth) {
        finish();
        faqDepth = 0;
      }
      const heading = lines[0] ?? "";
      if (faqHeading.test(heading)) {
        finish();
        faqDepth = block.depth;
        continue;
      }
      if (!questionPrefix.test(heading) && !(faqDepth && /[?？]$/u.test(heading))) finish();
    }
    for (const line of lines) {
      const markedQuestion = questionPrefix.test(line);
      if (markedQuestion || (faqDepth && block.type === "heading" && /[?？]$/u.test(line))) {
        finish();
        question = line.replace(questionPrefix, "").trim();
        accepting = faqDepth > 0;
      } else if (question && answerPrefix.test(line)) {
        accepting = true;
        const answer = line.replace(answerPrefix, "").trim();
        if (answer) answers.push(answer);
      } else if (accepting) {
        answers.push(line);
      }
    }
    if (!faqDepth && answers.length) finish();
  }
  finish();
  return [...pairs.values()];
}

const sentences = new Intl.Segmenter("ko", { granularity: "sentence" });

export function analyzeArticleText(content: string, title: string) {
  const blocks = parse(content);
  const summaryIndex = blocks.findIndex((block) => block.type === "heading" && summaryHeading.test(clean(textOf(block))));
  const summary = prose(section(blocks, summaryIndex));
  const paragraphs = prose(blocks);
  const candidates = summary.length ? summary : paragraphs;
  const lines = Array.from(new Set(candidates.flatMap((paragraph) =>
    Array.from(sentences.segment(paragraph), ({ segment }) => clean(segment)).filter(Boolean),
  ))).slice(0, 3);

  return {
    description: truncate(summary.length ? summary.join(" ") : paragraphs[0] ?? clean(title), 150),
    lines,
    faq: faqPairs(blocks),
  };
}
