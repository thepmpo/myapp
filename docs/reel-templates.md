# The PMPO 릴스 자료 MVP

관리자 메뉴의 `/admin/reels`에서 공개 인스타그램 릴스를 등록하고, `/admin/reels/[id]`에서 내 문구·색·사진·영상으로 바꿔요. 완성한 영상에 제목과 본문을 붙여 Circle 게시글로 올릴 수 있어요.

## 실행 순서

1. Supabase 테스트 프로젝트에서 먼저 [0053_reel_templates.sql](../supabase/migrations/0053_reel_templates.sql)을 실행해요. 기존 회원·게시글·댓글 테이블은 수정하지 않아요. 이 저장소의 예전 일회성 SQL까지 운영에 일괄 적용하지 마세요.
2. 웹 앱은 기존처럼 `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`를 쓰고, 아래 별도 프로그램은 같은 Supabase 프로젝트를 사용해요.
3. 별도 프로그램을 실행할 Linux 호스트에 Node.js 22.13 이상, FFmpeg/ffprobe, 최신 yt-dlp, 한국어 글꼴을 준비해요. FFmpeg는 `libx264`, `drawtext`, `gradients`가 있는 빌드를 사용해요. 기본 글꼴은 Debian/Ubuntu `fonts-noto-cjk` 경로를 사용합니다.
4. 아래 명령을 **서로 다른 터미널**에서 실행해요.

   ```sh
   npm ci --include=dev
   npm run dev
   ```

   ```sh
   npm run reels:worker
   ```

> **처리 프로그램(워커)**은 웹에서 받은 요청을 확인해서, 동영상을 받거나 새 MP4를 만드는 별도 프로그램이에요. Vercel의 웹 요청 안에서 동영상을 받거나 FFmpeg를 실행하지 않습니다. 운영에서는 웹 앱과 처리 프로그램을 각각 실행해야 해요.

| 설정 | 어디에 필요한가요? |
| --- | --- |
| `OPENAI_API_KEY` | OpenAI로 분석할 때 별도 처리 프로그램에 넣어요. |
| `REEL_OPENAI_MODEL` | 이미지와 정해진 JSON 응답 형식을 지원하는 모델. 기본값은 `gpt-4.1-mini`예요. |
| `REEL_LLAMA_URL` | OpenAI 대신 자체 분석 서버를 쓸 때 설정해요. 이미지 입력과 정해진 JSON 형식을 지원하는 llama.cpp 서버를 처리 프로그램과 같은 비공개 네트워크에 띄우고 서버 주소를 넣어요. |
| `REEL_LLAMA_MODEL` | 자체 분석 서버에서 사용할 모델 이름이에요. 기본값은 서버에 붙인 이름 `reel-vision`이에요. |
| `REEL_FFMPEG`, `REEL_FFPROBE`, `REEL_YTDLP` | 도구가 기본 명령으로 실행되지 않으면 실행 파일 경로를 지정해요. |
| `REEL_FONT_PATH` | 기본 글꼴 경로가 다를 때 한국어 글꼴 파일을 지정해요. `REEL_FONT_SANS_BOLD`처럼 모양·굵기별로도 지정할 수 있어요. |
| `REEL_CLOUD_WORKER` | 운영의 릴스 데이터 전용 Supabase와 웹 앱이 서로 다른 네트워크에 있을 때, 서버에 `1`을 설정해요. 웹 앱은 먼저 기존 사이트 계정을 확인하고, 비공개 `reel-worker-requests` 버킷을 통해 클라우드에 조회·등록을 요청해요. |
| `REEL_OWNER_USER_ID` | 릴스 작업을 할 기존 관리자 한 명의 사용자 ID예요. 운영 앱과 클라우드 연결 프로그램에 같은 값을 서버 설정으로 넣어요. |

`npm run reels:worker -- --once`는 각 종류의 대기 작업을 최대 하나씩 처리하고 끝나요. `--analysis-only`는 장면 분석을, `--render-only`는 MP4 만들기를 담당해요. 분석 시간이 길어져도 MP4를 따로 만들 수 있게 클라우드 테스트에서는 두 프로그램을 따로 실행해요. 작업 종류별로 처리 프로그램을 여러 개 실행해도 같은 작업을 동시에 가져가지 않아요. 프로그램은 작업마다 임시 폴더를 만들고 종료 시 정리합니다.

클라우드 테스트에서는 Qwen3-VL-2B-Instruct와 이미지 입력용 모델 파일을 llama.cpp에서 함께 실행해요. 처리 프로그램이 장면 사진을 같은 클라우드의 모델 서버로 보내므로 별도의 OpenAI 키가 필요 없어요.

클라우드 연결을 사용하는 운영 환경은 릴스 테이블만 별도 데이터베이스에 둬요. 웹 앱에서 로그인 확인에 쓰는 Supabase 값은 유지합니다. `workers/reels/bridge.ts`를 클라우드에서 분석용·영상 제작용 처리 프로그램과 함께 실행해요. 연결 프로그램의 `REEL_BRIDGE_REST_ORIGIN`은 전용 PostgREST 주소, `REEL_BRIDGE_JWT_SECRET`은 그 PostgREST 설정의 JWT 서명키예요. 파일용 `REEL_STORAGE_URL`과 `REEL_STORAGE_SERVICE_KEY`는 `reel-template-media`와 `reel-worker-requests`를 만든 Supabase의 값을 써요. 요청·응답 파일은 임시 통신에 사용하며 비공개입니다. 클라우드 서버가 멈추면 새 분석과 영상 제작이 대기합니다. 데이터베이스 백업은 클라우드 처리 서버 운영과 함께 관리해요.

## 요청 주소와 응답

> **API**는 다른 프로그램이 정해진 주소에 요청을 보내고 결과를 받는 방법이에요. **JSON**은 그 프로그램들이 읽을 수 있게 이름과 값을 정리한 글 형식이에요.

`GET /api/templates/schema`에서 분석 요청, 분석 결과, 영상 요청의 JSON 형식을 읽을 수 있어요. 릴스 주소에는 로그인한 운영자에게 발급된 Supabase 토큰을 `Authorization: Bearer <access_token>`으로 보냅니다. 대기 또는 처리 중은 `202`, 이미 끝난 같은 요청과 조회는 `200`이에요. 오류는 `{ "error": { "code": "...", "message": "..." } }` 형식입니다.

| 메서드와 주소 | 요청 / 응답 |
| --- | --- |
| `POST /api/templates/analyze` | `{ "url": "https://www.instagram.com/reel/…/" }` → `{ template }`. 같은 계정의 같은 릴스는 주소 뒤에 공유 정보가 붙어도 동일한 ID를 받아요. |
| `GET /api/templates` | 내 최근 자료 목록 `{ templates }`. |
| `GET /api/templates/[id]` | `{ template }`. `ready`이면 `attributes`에 `meta`, `style`, `scenes`가 들어 있어요. |
| `GET /api/templates/[id]/reference/[sceneId]` | 비교용 원본 스틸이 저장된 장면의 비공개 미리보기 주소 `{ url }`. |
| `POST /api/templates/assets` | `{ "contentType": "image/png", "size": 1234 }` → `{ asset: { path, token } }`. 그 정보로 Supabase의 `reel-template-media`에 브라우저에서 바로 업로드해요. |
| `POST /api/templates/[id]/renders` | 새 글자·색·장면 설정 → `{ render }`. 적용할 설정 전체를 작업과 함께 저장해요. 같은 설정으로 다시 요청하면 기존 작업을 받아요. |
| `GET /api/templates/[id]/renders` | 이 자료의 영상 작업 목록 `{ renders }`. |
| `GET /api/templates/[id]/renders/[jobId]` | `{ render }`. `ready`이면 10분 동안 유효한 `downloadUrl`이 포함돼요. 만료되면 다시 조회할 수 있어요. |
| `POST /api/templates/[id]/renders/[jobId]/publish` | `{ "title": "제목", "content": "본문" }` → `{ post }`. 같은 영상의 게시글이 있으면 그 글을 다시 열어요. |

`0054_reel_publication.sql`은 릴스 쪽 데이터베이스에 적용해요. 게시글에서 재생하는 영상은 게시글이 공개 상태일 때만 새 재생 주소를 받아요. 원본과 작업 목록은 운영자 화면에 남아요.

영상 요청 예시:

```json
{
  "text": "오늘 발견한 화면",
  "style": { "background": "#1B2533", "accent": "#F9868D" },
  "scenes": [
    { "id": 2, "text": "이 장면은 내 사진으로", "textPosition": "bottom", "motion": "slide-up" }
  ]
}
```

`text`만 보내면 첫 장면 문구를 바꿔요. 장면의 `text`가 따로 있으면 그 값을 우선합니다. 사진·영상을 바꾸려면 먼저 업로드하고, 그때 받은 `path`를 해당 장면의 `asset`에 넣으세요. 다른 사용자의 파일 경로나 임의의 웹 주소는 사용할 수 없어요. 요청을 받는 쪽이 줄바꿈 없는 최대 100자 문구와 실제 장면 번호를 확인해요.

나중에 **MCP 도구**로 공개할 때는 이 요청들을 호출하는 얇은 프로그램을 추가하면 돼요.

> **MCP 도구**는 AI가 다른 서비스의 기능을 호출할 수 있게 연결하는 기능이에요.

- `analyze_reel({url})` → 분석 요청 후 `template.id` 반환.
- `get_reel_template({id})` → 상태와 속성 JSON 확인.
- `render_reel({templateId, text, style?, scenes?})` → 영상 요청 후 작업 ID 반환.
- `get_reel_render({templateId, jobId})` → 상태와 MP4 링크 확인.

MCP 서버 자체는 이 MVP에 포함되지 않아요. 사용자 토큰 검증은 기존 API를 그대로 거치고, 작업을 실행하는 전용 비밀값을 MCP 호출자에게 주지 않아요.

## 분석·저장·영상 만들기

- 실제 길이와 화면 비율은 FFmpeg 도구로 읽어요. 큰 화면 변화부터 장면을 나누고, 뚜렷한 컷이 없으면 약한 화면 변화를 추정으로 표시해요. 최대 12장면의 처음과 끝 사진을 **한 요청**으로 보내요. 각 장면의 주요 색과 대비 영역, 화면이 많이 바뀐 위치도 직접 측정해요. 분당 전환 횟수는 후보 장면의 경계로 계산합니다. 음악의 빠르기는 소리에서 같은 간격을 찾을 수 있을 때만 표시합니다.
- `reel_templates`에 원문·상태·속성을 저장해요. `analysis_credits`는 분석을 예약했는지, 모델 요청을 시작했는지, 비용 기록을 남길 수 있는지를 추적합니다. 아직 결제나 실제 차감은 없어요. 결과가 불확실해도 같은 분석을 자동으로 다시 보내지 않습니다.
- `render_jobs`에 적용할 설정과 작업 상태, 완성 파일 위치를 저장해요. 사진과 결과 파일은 비공개 저장소에 놓아요. 분석 시 장면별 원본 사진 한 장을 운영자 비교용으로 저장해요. 완성 영상에는 새로 구성한 그래픽이나 직접 고른 사진·영상을 넣어요.
- 새 영상은 FFmpeg로 720×1280, 30프레임/초, 무음 H.264 MP4로 만들어요. 사진이나 영상이 없는 장면에는 카드 모음, 앱 화면, 순서 카드, 막대 그래프 중 하나와 움직이는 표시를 넣어요. 지원하는 전환은 바로 자르거나 부드럽게 나타났다 사라지는 방식이에요.
- 공개 릴스도 Instagram이 파일을 제공하지 않으면 실패 상태가 표시돼요. 로그인이 필요한 릴스를 받기 위한 쿠키나 브라우저 로그인 정보는 사용하지 않아요.
- 계정 기준 최초 분석 3건, 새 영상 12건, 파일 올리기 24건을 24시간에 허용해요. 오래된 결과·입력 파일 정리, 결제, 실패 작업을 다시 실행하는 운영 기능은 이후 단계입니다.

## 확인 명령

```sh
npm run reels:test
npx tsc --noEmit
npx eslint app/lib/reels app/api/templates app/templates workers/reels
npm run build
```

자동 테스트는 합성 영상에서 컷을 읽고, 모델 연결 방식마다 테스트용 AI 응답을 한 번 받아 같은 결과인지 비교해요. 바꾼 문구와 사진으로 실제 MP4를 만든 뒤 크기와 길이를 검사해요. 운영에 연결하기 전에는 별도 Supabase 프로젝트에서 실제 릴스로 확인해요.
