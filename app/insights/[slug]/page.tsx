import Link from 'next/link';
import { cache } from 'react';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { supabase } from '@/app/lib/supabase';
import { CATEGORY_LABELS } from '@/app/lib/insightsCategories';
import { articlePath } from '@/app/lib/articleSlug';
import { analyzeArticleText } from '@/app/lib/articleText';
import { getPublishedArticle } from '@/app/lib/publishedArticles';
import { DEFAULT_SOCIAL_IMAGE, EDITORIAL_AUTHOR, organization, SITE_HOME_URL, SITE_NAME, SITE_URL } from '@/app/lib/siteMetadata';
import JsonLd from '@/app/components/JsonLd';
import ArticleBody from '../_components/ArticleBody';
import BackButton from '../_components/BackButton';
import ArticleEngagement from '../_components/ArticleEngagement';
import ArticleViewRecorder from '../_components/ArticleViewRecorder';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const date = new Intl.DateTimeFormat('ko-KR', { dateStyle: 'long', timeZone: 'Asia/Seoul' });
const articleText = cache(analyzeArticleText);

export const dynamic = 'force-dynamic';

type ArticleProps = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: ArticleProps): Promise<Metadata> {
  const article = await getPublishedArticle((await params).slug);
  if (!article) notFound();
  const title = `${article.title} | ${SITE_NAME}`;
  const { description } = articleText(article.content, article.title);
  const url = `${SITE_URL}${articlePath(article)}`;
  const images = [article.image_url || DEFAULT_SOCIAL_IMAGE];
  return {
    title,
    description,
    alternates: { canonical: url },
    openGraph: {
      title, description, url, images, type: 'article', siteName: SITE_NAME, locale: 'ko_KR',
      publishedTime: article.created_at, modifiedTime: article.updated_at ?? article.created_at,
    },
    twitter: { card: 'summary_large_image', title, description, images },
  };
}

export default async function ArticleDetail({ params }: ArticleProps) {
  const article = await getPublishedArticle((await params).slug);
  if (!article) notFound();
  const { id } = article;
  let authorAvatarUrl: string | null = null;
  let authorBio: string | null = null;

  if (UUID_REGEX.test(article.author_id)) {
    const { data: profile } = await supabase
      .from('profiles')
      .select('avatar_url, bio')
      .eq('id', article.author_id)
      .maybeSingle();

    authorAvatarUrl = profile?.avatar_url ?? null;
    authorBio = profile?.bio ?? null;
  }

  const { data: commentsData } = await supabase
    .from('comments')
    .select('*')
    .eq('article_id', id)
    .order('created_at', { ascending: true });

  const comments = commentsData ?? [];

  const commentUserIds = Array.from(
    new Set(comments.map((c) => c.user_id).filter((uid) => uid && UUID_REGEX.test(uid)))
  );

  const commentNicknames: Record<string, string> = {};
  if (commentUserIds.length > 0) {
    const { data: profiles } = await supabase.from('profiles').select('id, nickname').in('id', commentUserIds);
    (profiles ?? []).forEach((p) => {
      commentNicknames[p.id] = p.nickname;
    });
  }

  const { data: articleLikes } = await supabase
    .from('likes')
    .select('id, user_id, comment_id')
    .eq('article_id', id);

  const commentIds = comments.map((c) => c.id);
  const { data: commentLikes } =
    commentIds.length > 0
      ? await supabase.from('likes').select('id, user_id, comment_id').in('comment_id', commentIds)
      : { data: [] };

  const categoryLabel = CATEGORY_LABELS[article.category];
  const url = `${SITE_URL}${articlePath(article)}`;
  const { description, lines, faq } = articleText(article.content, article.title);
  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Article', '@id': `${url}#article`, headline: article.title,
        description, datePublished: article.created_at,
        dateModified: article.updated_at ?? article.created_at,
        author: { '@type': 'Person', name: EDITORIAL_AUTHOR }, publisher: organization,
        image: [article.image_url || DEFAULT_SOCIAL_IMAGE], mainEntityOfPage: { '@type': 'WebPage', '@id': url },
        inLanguage: 'ko', articleSection: categoryLabel,
      },
      {
        '@type': 'BreadcrumbList', '@id': `${url}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: SITE_NAME, item: SITE_HOME_URL },
          { '@type': 'ListItem', position: 2, name: categoryLabel, item: `${SITE_URL}/insights/${article.category}` },
          { '@type': 'ListItem', position: 3, name: article.title, item: url },
        ],
      },
      ...(faq.length ? [{
        '@type': 'FAQPage', '@id': `${url}#faq`,
        mainEntity: faq.map(({ question, answer }) => ({
          '@type': 'Question', name: question, acceptedAnswer: { '@type': 'Answer', text: answer },
        })),
      }] : []),
    ],
  };

  return (
    <article className="max-w-[1280px] mx-auto px-5 sm:px-8 pt-8 pb-24 lg:pb-8">
      <JsonLd data={structuredData} />
      <ArticleViewRecorder articleId={id} />

      <BackButton label={categoryLabel} />

      <span className="block mb-3 text-xs font-bold text-ink-soft">{categoryLabel}</span>

      <h1 className="mb-3 text-3xl leading-tight font-bold text-ink sm:text-[48px]">{article.title}</h1>

      <div className="mb-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-ink-soft">
        <Link href={`/profile/${article.author_id}`} className="inline-flex items-center gap-2 font-semibold text-ink hover:text-accent">
          {authorAvatarUrl && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={authorAvatarUrl} alt="" className="size-6 rounded-full object-cover" />
          )}
          작성자 {EDITORIAL_AUTHOR}
        </Link>
        <span>작성일 <time dateTime={article.created_at}>{date.format(new Date(article.created_at))}</time></span>
        {article.updated_at && <span>수정일 <time dateTime={article.updated_at}>{date.format(new Date(article.updated_at))}</time></span>}
      </div>

      {lines.length > 0 && (
        <section aria-labelledby="article-summary" className="mb-6 max-w-[880px] rounded-xl border border-border bg-surface p-5">
          <h2 id="article-summary" className="mb-2 text-sm font-bold text-ink">핵심 요약</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm leading-relaxed text-ink-soft">
            {lines.map((line) => <li key={line}>{line}</li>)}
          </ul>
        </section>
      )}

      {article.image_url && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={article.image_url} alt="" className="w-full rounded-lg mb-4 object-cover" />
      )}

      <div className="max-w-[880px]">
        <ArticleBody content={article.content} />
        {authorBio && <p className="mb-5 text-xs leading-relaxed text-ink-soft">{authorBio}</p>}

        <ArticleEngagement
          articleId={id}
          articleAuthorId={article.author_id}
          initialComments={comments}
          initialCommentNicknames={commentNicknames}
          initialArticleLikes={articleLikes ?? []}
          initialCommentLikes={commentLikes ?? []}
        />
      </div>
    </article>
  );
}
