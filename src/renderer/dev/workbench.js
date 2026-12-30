/* Meridian Workbench — UI (runs in the internal workbench page; only `window.workbench` is available).
 *
 *   file tree (lazy) | editor tabs + Monaco | terminal tabs + xterm.js
 *   top bar: one agent control (its maker's mark + name, a menu of the agents with their state:
 *   ready / sign in / install), and "Preview" (opens a URL in split view)
 *
 * Every name/path from disk is rendered with textContent or esc(). Paths sent to main are always
 * relative to the project root; main re-checks them.
 */

// Localize the initial markup before any project, terminal or plugin data arrives.
// The browser's own language (the app locale, which it writes into the page as it serves it);
// navigator.language only where that's missing (an older browser, a test page). On a first run
// navigator.language can still be the system's before the profile's languages reach the page.
const WB_LANG = document.documentElement.dataset.appLang || navigator.language || '';
const WB_KO = /^ko(?:-|$)/i.test(WB_LANG);
const WB_RU = /^ru\b/i.test(WB_LANG);
const WB_LABELS = new Map([
  ['Only this project is visible to it, nothing else on this computer.', '이 컴퓨터에서 현재 프로젝트에만 접근할 수 있습니다.'],
  ['It hit its plan’s limit. When the limit resets, Meridian types “continue” and it goes on.', '요금제의 사용량 한도에 도달했습니다. 한도가 초기화되면 Meridian이 ‘continue’를 입력해 작업을 이어갑니다.'],
  ['Claude Code asks before it reads .env, keys or credentials files.', 'Claude Code가 .env, 키 또는 인증 정보 파일을 읽기 전에 묻습니다.'],
  ['Turn it on to continue this session on your phone or at claude.ai/code.', '켜면 휴대전화나 claude.ai/code에서 이 세션을 이어갈 수 있습니다.'],
  ['Claude Code is connecting it; the tab’s RC fills in when it’s on.', 'Claude Code가 연결 중입니다. 연결되면 탭의 RC 표시가 채워집니다.'],
  ['Continue this session on your phone (the Claude app) or at claude.ai/code.', '휴대전화의 Claude 앱이나 claude.ai/code에서 이 세션을 이어갈 수 있습니다.'],
  [' It can be switched after the session’s first answer.', ' 첫 답변을 받은 후 변경할 수 있습니다.'],
  [' Switching restarts the session where it left off.', ' 변경하면 중단한 지점에서 세션을 다시 시작합니다.'],
  ['This session can’t see or use the browser.', '이 세션에서는 브라우저를 보거나 사용할 수 없습니다.'],
  ['Session settings: account, browser tools, permissions, secrets', '세션 설정 · 계정, 브라우저 도구, 권한, 보안 정보'],
  ['Browser tools: full control, it acts in the browser without asking', '브라우저 전체 제어 · 에이전트가 승인 없이 브라우저를 조작합니다.'],
  ['Bypass: it runs commands and changes files without asking', '승인 절차 생략 · 묻지 않고 명령을 실행하고 파일을 변경합니다.'],
  ['Session settings', '세션 설정'],
  ['Turn Remote Control on', '원격 제어 켜기'],
  ['Turn Remote Control off', '원격 제어 끄기'],
  ['Usage limit', '사용량 한도'],
  ['Guarded', '보호 중'],
  ['Secret files', '보안 정보 파일'],
  ['Vault secrets', '보관소의 보안 정보'],
  ['Connecting…', '연결 중…'],
  ['Remote Control', '원격 제어'],
  ['Permissions', '권한'],
  ['Not connected', '연결되지 않음'],
  ['Default', '기본값'],
  ['Account', '계정'],
  ['Show in Finder', 'Finder에서 보기'], // platform-ok: the caller checks IS_MAC.
  ['Everything lives in one folder: plugins/ (add-ons, one file each), user.css (styles), settings.json (fonts, theme, layout), AGENTS.md (instructions for the AI) and API.md (the reference). You can edit them yourself.', '한 폴더에서 plugins/(플러그인당 파일 하나), user.css(스타일), settings.json(글꼴, 테마, 레이아웃), AGENTS.md(AI 지침), API.md(참조 문서)를 직접 편집할 수 있습니다.'],
  ['Screen Recording', '화면 기록'],
  ['Accessibility', '손쉬운 사용'],
  ['Files and Folders', '파일 및 폴더'],
  ['Full Disk Access', '전체 디스크 접근 권한'],
  ['Automation', '자동화'],
  ['Screenshots of other apps or the desktop (screencapture).', '다른 앱이나 데스크탑을 캡처합니다(screencapture).'],
  ['Clicking and typing in other apps (osascript System Events).', '다른 앱에서 클릭하거나 텍스트를 입력합니다(osascript System Events).'],
  ['Your Desktop, Documents and Downloads folders (screenshots, for one). macOS asks for each the first time.', '스크린샷 등이 있는 데스크탑, 문서, 다운로드 폴더에 접근합니다. macOS에서 폴더마다 처음 접근할 때 허용 여부를 묻습니다.'],
  ['Reading Mail, Messages, Safari data and other protected folders.', 'Mail, 메시지, Safari 데이터와 보호된 다른 폴더를 읽습니다.'],
  ['Telling other apps what to do with AppleScript. macOS asks for each app the first time.', 'AppleScript로 다른 앱을 제어합니다. macOS에서 앱마다 처음 제어할 때 허용 여부를 묻습니다.'],
  ['Asks per app', '앱별로 묻기'],
  ['Agents can', '에이전트 허용됨'],
  ['Needed now', '지금 필요함'],
  ['Asks per folder', '폴더별로 묻기'],
  ['Allow for agents', '에이전트에 허용'],
  ['Agent permissions', '에이전트 권한'],
  ['Not available in this build.', '이 빌드에서는 사용할 수 없습니다.'],
  ['Agents run under Meridian Agents, so macOS asks about it, not about each agent. One switch in System Settings covers them all and survives their updates.', '모든 에이전트가 Meridian Agents로 실행되므로 macOS에서 권한을 한 번에 요청합니다. 시스템 설정에서 한 번 허용하면 에이전트를 업데이트해도 권한이 유지됩니다.'], // platform-ok: apermOn checks for darwin.
  ['Like a desktop code editor: files on the left, tabs on top, the terminal below, a status bar.', '일반 코드 편집기처럼 왼쪽에 파일 목록, 위쪽에 탭, 아래쪽에 터미널과 상태 표시줄을 배치합니다.'],
  ['Soft: a regular font in the editor, warm colours, rounded corners. Light or dark, as Meridian is.', '일반 글꼴과 따뜻한 색상, 둥근 모서리를 사용합니다. 밝기는 Meridian 테마를 따릅니다.'],
  ['The editor and the agents: no status bar, hairline borders, the file tools on hover.', '상태 표시줄을 숨기고 얇은 테두리를 사용합니다. 파일에 마우스를 올리면 도구가 표시됩니다.'],
  ['Agents can read this file. Keep it out of the project if you can.', '에이전트가 이 파일을 읽을 수 있습니다. 가능하면 프로젝트 밖에 보관하세요.'],
  ['Sandbox network on (needed for Claude Code / Codex to reach their APIs)', '샌드박스 네트워크를 켰습니다. Claude Code와 Codex가 API에 연결할 때 필요합니다.'],
  ['Sandbox network off — containers start with no network', '샌드박스 네트워크를 껐습니다. 컨테이너를 시작하면 네트워크가 차단됩니다.'],
  ['Agents read these conventions before working here. Click a heading to jump to it.', '에이전트는 작업을 시작하기 전에 이 규칙을 읽습니다. 제목을 클릭하면 해당 항목으로 이동합니다.'],
  ['Run agents in a container — install OrbStack or Docker Desktop', '컨테이너에서 에이전트를 실행하려면 OrbStack이나 Docker Desktop을 설치하세요.'],
  ['Run Claude Code, Codex or a shell in a Docker sandbox', 'Docker 샌드박스에서 Claude Code, Codex 또는 셸 실행'],
  ['Install OrbStack or Docker Desktop to run Claude Code, Codex or a shell in a container that only sees this project — no home folder, no SSH keys, no Docker socket.', 'OrbStack이나 Docker Desktop을 설치하면 이 프로젝트에만 접근할 수 있는 컨테이너에서 Claude Code, Codex 또는 셸을 실행할 수 있습니다. 홈 폴더, SSH 키, Docker 소켓에는 접근할 수 없습니다.'],
  ['Network access', '네트워크 접근'],
  ['(on by default: agents need it to reach their API — it also lets them reach any site)', '(기본값은 켜짐입니다. 에이전트가 API에 연결하려면 필요하며 다른 모든 사이트에도 접속할 수 있습니다.)'],
  ['A folder for your posts, notes or code that you work on with agents. Meridian creates the structure, AGENTS.md / CLAUDE.md conventions and a git repository.', '에이전트와 함께 글, 메모, 코드를 작성하는 폴더입니다. Meridian이 폴더 구조와 AGENTS.md 및 CLAUDE.md 규칙 파일을 만들고 Git 저장소를 설정합니다.'],
  ['Initialize a git repository', 'Git 저장소 초기화'],
  ['Add a starter Claude Code skill (.claude/skills/)', 'Claude Code 기본 스킬 추가 (.claude/skills/)'],
  ['e.g. a “Run tests” button', '‘테스트 실행’ 버튼 만들기'],
  ['e.g. a checklist on the right', '오른쪽에 체크리스트 표시'],
  ['e.g. a “Deploy” button: npm run deploy', 'npm run deploy를 실행하는 ‘배포’ 버튼 만들기'],
  ['e.g. a colour palette that copies hex', '색상 코드를 복사하는 팔레트 만들기'],
  ['Your own styles (user.css)', '내 스타일 (user.css)'],
  ['Your own settings (settings.json)', '내 설정 (settings.json)'],
  ['No sessions running. Start one with + or from the toolbar.', '실행 중인 세션이 없습니다. + 버튼이나 도구 모음에서 시작하세요.'],
  ['Open a project to start a session.', '프로젝트를 열면 세션을 시작할 수 있습니다.'],
  ['Exited', '종료됨'],
  ['Shell', '셸'],
  ['Starting', '시작 중'],
  ['Agent', '에이전트'],
  ['Bring changes into the project…', '프로젝트에 변경 사항 반영…'],
  ['Merge', '병합'],
  ['Open pull request', '풀 리퀘스트 열기'],
  ['Delete copy and changes', '복사본과 변경 사항 삭제'],
  ['Delete the copy', '복사본 삭제'],
  ['double-click', '더블 클릭'],
  ['Mark as Read', '읽음으로 표시'],
  ['Mark as Unread', '읽지 않음으로 표시'],
  ['Unmute', '알림 켜기'],
  ['Mute', '알림 끄기'],
  ['Restart shell', '셸 다시 시작'],
  ['Open on phone', '휴대전화에서 열기'],
  ['Chat settings…', '채팅 설정…'],
  ['Done, restart and retry', '완료 후 다시 시작하고 재시도'],
  ['Agent sessions', '에이전트 세션'],
  ['Agents can use this browser', '에이전트가 이 브라우저를 사용할 수 있습니다'],
  ['Chats', '채팅'],
  ['Add a repository', '저장소 추가'],
  ['Show its chats', '채팅 보기'],
  ['Hide its chats', '채팅 숨기기'],
  ['Check again', '다시 확인'],
  ['Checked again', '다시 확인했습니다'],
  ['Claude Code hasn’t shown this chat’s link yet. Type /remote-control in the chat to see it.', 'Claude Code에서 아직 채팅 링크를 표시하지 않았습니다. 채팅에 /remote-control을 입력하면 링크를 확인할 수 있습니다.'],
  ['Claude Code isn’t installed — install it, or edit the files here yourself', 'Claude Code를 설치하거나 여기에서 직접 파일을 수정하세요.'],
  ['Claude Code’s own list…', 'Claude Code의 세션 목록…'],
  ['Clear', '비우기'],
  ['Click a bar or drag across several to see the turns and what made them cost.', '막대를 클릭하거나 여러 막대를 드래그하면 해당 대화와 사용량이 발생한 원인을 확인할 수 있습니다.'],
  ['Close (Esc)', '닫기(Esc)'],
  ['Comment', '댓글'],
  ['Context Insights', '컨텍스트 분석'],
  ['Context window', '컨텍스트 창'],
  ['Copy Image', '이미지 복사'],
  ['Copy link', '링크 복사'],
  ['Could not copy', '복사하지 못했습니다'],
  ['Docker isn’t running', 'Docker가 실행 중이지 않습니다'],
  ['Don’t bring programs back here', '여기에서 프로그램 복원 안 함'],
  ['Don’t continue', '계속하지 않기'],
  ['Enter an http(s) URL, e.g. http://localhost:3000', 'http://localhost:3000과 같이 http 또는 https로 시작하는 주소를 입력하세요.'],
  ['Find a chat or start one…', '채팅 검색 또는 시작…'],
  ['Fit', '화면에 맞추기'],
  ['Fit (0)', '화면에 맞추기 (0)'],
  ['Free space', '여유 공간'],
  ['Get OrbStack', 'OrbStack 다운로드'],
  ['Hide these images', '이미지 숨기기'],
  ['Ignored for this project · undo in Customize', '이 프로젝트에서 무시합니다. 맞춤 설정에서 되돌릴 수 있습니다.'],
  ['Insights', '분석'],
  ['Invalid name', '사용할 수 없는 이름입니다'],
  ['Its site isn’t running', '사이트가 실행 중이지 않습니다'],
  ['Keep it as it is now', '현재 상태 유지'],
  ['Keep mine', '내 변경 사항 유지'],
  ['Keep the copy', '복사본 유지'],
  ['Later', '나중에'],
  ['Load disk version', '디스크에 저장된 버전 불러오기'],
  ['Manage', '관리'],
  ['More in Settings › AI', '설정 › AI에서 더 보기'],
  ['Muted', '알림 끔'],
  ['NEW', '신규'],
  ['New chat', '새 채팅'],
  ['New chat started with the fix', '수정 요청으로 새 채팅을 시작했습니다'],
  ['No sessions in this project yet', '아직 이 프로젝트에 세션이 없습니다'],
  ['No turns of the main session here.', '여기에는 기본 세션의 대화가 없습니다.'],
  ['Not now', '나중에'],
  ['Nothing to paste', '붙여넣을 내용이 없습니다'],
  ['Nothing was added; Claude Code’s answer is in its terminal', '추가된 항목이 없습니다. Claude Code의 답변은 터미널에서 확인하세요.'],
  ['Open next to the chat', '채팅 옆에 열기'],
  ['Open on your phone', '휴대전화에서 열기'],
  ['Own copy of the project', '별도 프로젝트 복사본'],
  ['Pick up a recent Claude Code session in this project', '이 프로젝트의 최근 Claude Code 세션 이어가기'],
  ['Point the phone camera', '휴대전화 카메라로 스캔하세요'],
  ['Programs in this chat won’t come back after a restart', '다시 시작하면 이 채팅의 프로그램은 복원되지 않습니다'],
  ['Project health: how this project is set up for Claude Code', 'Claude Code용 프로젝트 설정 점검'],
  ['Read the session again', '세션 다시 읽기'],
  ['Reading the session…', '세션 읽는 중…'],
  ['Recent', '최근 항목'],
  ['Remove from list', '목록에서 삭제'],
  ['Its running chats will be closed. The folder and its files stay as they are.', '실행 중인 채팅이 닫힙니다. 폴더와 파일은 그대로 유지됩니다.'],
  ['Remove', '삭제'],
  ['Remove this comment', '댓글 삭제'],
  ['Restart session', '세션 다시 시작'],
  ['Restart this session in another permission mode', '다른 권한 모드로 이 세션 다시 시작'],
  ['Restart with bypass permissions?', '권한 확인을 건너뛰도록 다시 시작할까요?'],
  ['Restore as it was', '이전 상태로 복원'],
  ['Resume', '이어가기'],
  ['Resume Claude Code', 'Claude Code 이어가기'],
  ['Resume Claude Code…', 'Claude Code 이어가기…'],
  ['Resume a recent Claude Code session', '최근 Claude Code 세션 이어가기'],
  ['Run agents in a sandbox', '샌드박스에서 에이전트 실행'],
  ['Safe Mode on. Reload the Workbench to fully stop plugins that already ran.', '안전 모드를 켰습니다. 이미 실행한 플러그인을 완전히 중지하려면 워크벤치를 새로고침하세요.'],
  ['Sandbox', '샌드박스'],
  ['Sessions', '세션'],
  ['Start', '시작'],
  ['Start OrbStack or Docker Desktop, then check again.', 'OrbStack 또는 Docker Desktop을 실행한 다음 다시 확인하세요.'],
  ['Start a chat to send them', '채팅을 시작하면 보낼 수 있습니다'],
  ['Start an agent in this project', '이 프로젝트에서 에이전트 시작'],
  ['Symlink', '심볼릭 링크'],
  ['Symlink to a location outside the project — not opened', '프로젝트 외부를 가리키는 심볼릭 링크라 열지 않았습니다'],
  ['That chat has ended', '종료된 채팅입니다'],
  ['The editor failed to load', '편집기를 불러오지 못했습니다'],
  ['The file is in the chat’s prompt', '채팅 입력창에 파일을 추가했습니다'],
  ['This file changed on disk while you have unsaved edits.', '저장하지 않은 변경 사항이 있는 동안 디스크의 파일이 변경되었습니다.'],
  ['This file was deleted on disk. Save to recreate it.', '디스크에서 파일이 삭제되었습니다. 저장하면 다시 만들어집니다.'],
  ['Turn on and show the code', '켜고 코드 보기'],
  ['Unread', '읽지 않음'],
  ['Usage limits', '사용량 한도'],
  ['Waiting for Claude Code’s link…', 'Claude Code 링크 대기 중…'],
  ['What should change here?', '어떤 부분을 변경할까요?'],
  ['What this chat changed', '이 채팅에서 변경한 내용'],
  ['Where the usage went', '사용량 내역'],
  ['Zoom in (+)', '확대 (+)'],
  ['Zoom out (−)', '축소 (−)'],
  ['Calm', '차분한 테마'],
  ['Familiar', '기본형'],
  ['Minimal', '간결한 테마'],
  ['New or changed secrets reach terminals started after you save. Claude Code sessions started here also ask you before reading .env, keys or credentials files. File tools are checked by path (symlinks resolved); shell commands only by a name match — a command that reads a secret indirectly isn’t caught.', '수정하거나 추가한 보안 정보는 저장 후 새로 연 터미널에 전달됩니다. 여기에서 시작한 Claude Code 세션은 .env, 키 또는 인증 정보 파일을 읽기 전에 허가를 요청합니다. 파일 도구는 심볼릭 링크를 해석한 실제 경로를 검사합니다. 셸 명령은 파일명만 비교하므로 보안 정보를 간접적으로 읽는 명령은 감지하지 못합니다.'],
  ['Write yourself a plugin right here…', '여기에서 플러그인 만들기…'],
  ['Your changes', '내 변경 사항'],
  ['Your own look', '내 테마'],
  [' — start without plugins, user.css and settings.json. Use it if an add-on breaks the Workbench.', ' · 플러그인, user.css, settings.json 없이 시작합니다. 추가 기능 때문에 워크벤치에 문제가 생기면 사용하세요.'],
  ['(leave empty to keep the current value)', '(비워 두면 현재 값이 유지됩니다)'],
  ['(project secrets only)', '(프로젝트 보안 정보만 해당)'],
  ['A name like fix-login', '예: fix-login'],
  ['API keys and tokens, encrypted with your system’s secure storage. Terminals and agents started here get them as environment variables; agents never see them as text.', 'API 키와 토큰은 시스템 보안 저장소를 통해 암호화됩니다. 여기서 시작한 터미널과 에이전트에는 환경 변수로 전달되며 에이전트에 텍스트로 노출되지 않습니다.'],
  ['Add', '추가'],
  ['Add a secret', '보안 정보 추가'],
  ['Add to Favorites', '즐겨찾기에 추가'],
  ['Add to vault', '보관소에 추가'],
  ['Added', '추가됨'],
  ['Add…', '추가…'],
  ['Advanced', '고급'],
  ['All projects', '모든 프로젝트'],
  ['Allow…', '허용…'],
  ['As it was', '원래대로'],
  ['Available in', '사용 범위'],
  ['Back to your own look', '내 테마로 돌아가기'],
  ['Checking for Docker…', 'Docker 확인 중…'],
  ['Choose where to create it', '생성할 위치 선택'],
  ['Choose…', '선택…'],
  ['Claude Code is writing it…', 'Claude Code가 작성 중입니다…'],
  ['Claude Code skills', 'Claude Code 스킬'],
  ['Claude’s review', 'Claude의 리뷰'],
  ['Close the diff', '변경 사항 비교 닫기'],
  ['Close the pull request', '풀 리퀘스트 닫기'],
  ['Commit', '커밋'],
  ['Commit All', '모두 커밋'],
  ['Committed', '커밋 완료'],
  ['Committing…', '커밋 중…'],
  ['Conflict', '충돌'],
  ['Copied', '복사됨'],
  ['Create AGENTS.md + CLAUDE.md', 'AGENTS.md와 CLAUDE.md 생성'],
  ['Create a pull request for this branch (gh pr create --fill)', '이 브랜치로 풀 리퀘스트 생성 (gh pr create --fill)'],
  ['Create hub', '허브 만들기'],
  ['Creating the branch…', '브랜치 생성 중…'],
  ['Creating the pull request…', '풀 리퀘스트 생성 중…'],
  ['Customization changed', '맞춤 설정 변경됨'],
  ['Customizations are off (Safe Mode). Click to manage.', '안전 모드에서 맞춤 설정이 꺼져 있습니다. 클릭하여 관리하세요.'],
  ['Customize', '맞춤 설정'],
  ['Customizing is unavailable right now.', '현재 맞춤 설정을 사용할 수 없습니다.'],
  ['Delete', '삭제'],
  ['Deleted', '삭제됨'],
  ['Discard changes', '변경 사항 삭제'],
  ['Discarding…', '변경 사항 삭제 중…'],
  ['Dismiss', '닫기'],
  ['Docker is installed but not running', 'Docker가 설치되어 있지만 실행 중이 아닙니다'],
  ['Done', '완료'],
  ['Edit', '수정'],
  ['Edit secret', '보안 정보 수정'],
  ['Encrypted with your system’s secure storage. It reaches terminals and agents that Meridian starts on this computer as the environment variable of this name — never as text in files or chat. Sandboxes only get the secrets you pick when you start one.', '시스템 보안 저장소를 통해 암호화됩니다. 이 컴퓨터에서 Meridian이 시작한 터미널과 에이전트에 지정한 이름의 환경 변수로 전달되며 파일이나 채팅에 텍스트로 입력되지 않습니다. 샌드박스에는 시작할 때 선택한 보안 정보만 전달됩니다.'],
  ['Example', '예시'],
  ['Failed to load', '불러오지 못했습니다'],
  ['Give the hub a name', '허브 이름 입력'],
  ['Hide', '숨기기'],
  ['Hide what it changes', '변경 사항 숨기기'],
  ['Hub', '허브'],
  ['Initialize Repository', '저장소 초기화'],
  ['Initializing…', '초기화 중…'],
  ['Keep', '유지'],
  ['Loading…', '불러오는 중…'],
  ['Location', '위치'],
  ['Meridian example', 'Meridian 예시'],
  ['Modified', '수정됨'],
  ['Move to vault', '보관소로 이동'],
  ['My change', '내 변경 사항'],
  ['Name', '이름'],
  ['New Branch…', '새 브랜치…'],
  ['New branch name', '새 브랜치 이름'],
  ['New hub', '새 허브'],
  ['New or changed code: Meridian asks you once before it runs', 'Meridian은 새 코드나 변경된 코드를 실행하기 전에 한 번 승인을 요청합니다'],
  ['New — approve it to run it', '새 플러그인입니다. 승인하면 실행됩니다.'],
  ['No changes.', '변경 사항이 없습니다.'],
  ['No chat to send it to', '전송할 채팅이 없습니다'],
  ['No files yet.', '아직 파일이 없습니다.'],
  ['No main branch to compare with.', '비교할 기본 브랜치가 없습니다.'],
  ['No open pull requests.', '열린 풀 리퀘스트가 없습니다.'],
  ['No secret files found', '보안 정보 파일을 찾지 못했습니다'],
  ['No secrets yet. Paste a key into a terminal and Meridian will offer to store it, or click Add.', '아직 보안 정보가 없습니다. 터미널에 키를 붙여넣으면 저장 여부를 묻습니다. ‘추가’를 클릭해 직접 저장할 수도 있습니다.'],
  ['None found (.env, keys, credentials files).', '.env, 키 또는 인증 정보 파일을 찾지 못했습니다.'],
  ['Not chosen', '선택 안 함'],
  ['Not committed', '커밋하지 않음'],
  ['Note — where it’s used', '메모 · 사용처'],
  ['Nothing found.', '찾은 항목이 없습니다.'],
  ['Nothing this chat changed is left uncommitted.', '이 채팅에서 변경한 내용은 모두 커밋했습니다.'],
  ['Off', '끔'],
  ['Off — click to turn on', '꺼짐 · 클릭하여 켜기'],
  ['On', '켬'],
  ['On — click to turn off', '켜짐 · 클릭하여 끄기'],
  ['Open Customize', '맞춤 설정 열기'],
  ['Open File', '파일 열기'],
  ['Open a project first', '먼저 프로젝트를 여세요'],
  ['Open folder', '폴더 열기'],
  ['Open its code', '코드 열기'],
  ['Open on GitHub', 'GitHub에서 열기'],
  ['Open this chat', '이 채팅 열기'],
  ['Other changes', '기타 변경 사항'],
  ['Pass to sandboxed agents in this project by default', '기본적으로 이 프로젝트의 샌드박스 에이전트에 전달'],
  ['Paste anyway', '그대로 붙여넣기'],
  ['Pin this workbench tab in the sidebar', '이 워크벤치 탭을 사이드바에 고정'],
  ['Pin to sidebar', '사이드바에 고정'],
  ['Plugin', '플러그인'],
  ['Plugin name', '플러그인 이름'],
  ['Project', '프로젝트'],
  ['Publish this branch (git push --set-upstream origin)', '이 브랜치 게시 (git push --set-upstream origin)'],
  ['Pull', '풀'],
  ['Pull requests', '풀 리퀘스트'],
  ['Pulled', '가져오기 완료'],
  ['Pulling…', '가져오는 중…'],
  ['Push', '푸시'],
  ['Pushed', '푸시 완료'],
  ['Pushing…', '푸시 중…'],
  ['Reading the pull request…', '풀 리퀘스트 확인 중…'],
  ['Reading the repository…', '저장소 확인 중…'],
  ['Recent commits', '최근 커밋'],
  ['Recent files', '최근 파일'],
  ['Reload now', '지금 다시 불러오기'],
  ['Reload the Workbench to stop plugins?', '플러그인을 중지하려면 워크벤치를 다시 불러올까요?'],
  ['Renamed', '이름 변경됨'],
  ['Replaces the stored value with this name.', '이 이름으로 저장한 값을 바꿉니다.'],
  ['Rescan', '다시 검사'],
  ['Reveal', '표시'],
  ['Review', '검토'],
  ['Review again', '다시 검토'],
  ['Review changes', '변경 사항 검토'],
  ['Claude looks over your uncommitted changes', 'Claude가 커밋되지 않은 변경 사항을 검토합니다.'],
  ['Review chat started', '리뷰 채팅을 시작했습니다'],
  ['Review with Claude', 'Claude로 검토'],
  ['Reviewing…', '검토 중…'],
  ['Review…', '검토…'],
  ['Safe Mode', '안전 모드'],
  ['Safe Mode is on: none of your changes apply.', '안전 모드에서는 변경 사항이 적용되지 않습니다.'],
  ['Safe Mode off — customizations loaded', '안전 모드를 끄고 맞춤 설정을 불러왔습니다'],
  ['Safe Mode on — no plugins, user.css or settings.json', '안전 모드에서는 플러그인, user.css, settings.json을 사용하지 않습니다'],
  ['Safe Mode: customizations are off', '안전 모드에서 맞춤 설정이 꺼져 있습니다'],
  ['Save', '저장'],
  ['Save &amp; paste reference', '저장 후 참조 붙여넣기'],
  ['Secret files in this project', '이 프로젝트의 보안 정보 파일'],
  ['Secrets vault', '시크릿 보관소'],
  ['Send to a chat', '채팅으로 보내기'],
  ['Send to which chat?', '어느 채팅으로 보낼까요?'],
  ['Setting', '설정'],
  ['Show in Customize', '맞춤 설정에서 보기'],
  ['Show in folder', '폴더에서 보기'],
  ['Show the value for 20 seconds', '20초 동안 값 표시'],
  ['Show what it changes', '변경 사항 보기'],
  ['Stage', '스테이징'],
  ['Stage all', '모두 스테이징'],
  ['Staged', '스테이징된 변경 사항'],
  ['Staging…', '스테이징 중…'],
  ['Start Claude Code here', '여기에서 Claude Code 시작'],
  ['Stop waiting (Claude Code keeps its terminal)', '대기 중지 (Claude Code 터미널은 유지됩니다)'],
  ['Style', '스타일'],
  ['Switch or create a branch', '브랜치 전환 또는 생성'],
  ['Switching…', '전환 중…'],
  ['Template', '템플릿'],
  ['Terminals started from now on won’t get it. This can’t be undone.', '이제 새로 여는 터미널에 전달되지 않습니다. 이 작업은 취소할 수 없습니다.'],
  ['The current branch', '현재 브랜치'],
  ['The file is not in git: it goes to the Trash.', 'Git에서 추적하지 않는 파일이므로 휴지통으로 이동합니다.'],
  ['This branch', '이 브랜치'],
  ['This branch has no commits of its own.', '이 브랜치에서 추가한 커밋이 없습니다.'],
  ['This brings back the last committed version. It can’t be undone.', '마지막으로 커밋한 버전으로 복원합니다. 이 작업은 취소할 수 없습니다.'],
  ['This folder isn’t a git repository.', '이 폴더는 Git 저장소가 아닙니다.'],
  ['This looks like a secret', '보안 정보로 보입니다'],
  ['This plugin didn’t register anything', '이 플러그인이 등록한 항목이 없습니다'],
  ['This project only', '이 프로젝트만'],
  ['Turn off Safe Mode', '안전 모드 끄기'],
  ['Type changed', '유형 변경됨'],
  ['Undo', '실행 취소'],
  ['Undo this change', '변경 취소'],
  ['Unstage', '스테이징 해제'],
  ['Unstage all', '모두 스테이징 해제'],
  ['Unstaging…', '스테이징 해제 중…'],
  ['Untracked', '추적 안 함'],
  ['Use it', '사용하기'],
  ['Used by sandboxed agents', '샌드박스 에이전트에서 사용 중'],
  ['Value', '값'],
  ['Viewing only: this repository is outside the project.', '프로젝트 외부 저장소는 조회만 가능합니다.'],
  ['Write a commit message', '커밋 메시지 입력'],
  ['Write yourself a plugin', '내 플러그인 만들기'],
  ['Checking…', '확인 중…'],
  ['Installed', '설치됨'],
  ['Installing…', '설치 중…'],
  ['Not installed', '설치되지 않음'],
  ['Ready', '준비됨'],
  ['Sign in', '로그인'],
  ['Install…', '설치…'],
  ['Install', '설치'],
  ['Cancel', '취소'],
  ['OK', '확인'],
  ['Usage', '사용량'],
  ['Agents on this computer', '이 컴퓨터의 에이전트'],
  ['The folder and everything in it can be restored from the Trash.', '폴더와 그 안의 모든 항목은 휴지통에서 복원할 수 있습니다.'],
  ['You can restore it from the Trash.', '휴지통에서 복원할 수 있습니다.'],
  ['Workbench', '워크벤치'],
  ['Switch project', '프로젝트 전환'],
  ['No project', '선택한 프로젝트 없음'],
  ['Start an agent', '에이전트 시작'],
  ['Plugin buttons', '플러그인 버튼'],
  ['Open your dev server next to the workbench', '워크벤치 옆에 개발 서버 열기'],
  ['Preview URL', '미리보기 주소'],
  ['Preview', '미리보기'],
  ['Panels', '패널'],
  ['Hub: conventions and recent files', '허브 규칙 및 최근 파일'],
  ['Your keys, kept safe for agents', '에이전트가 사용할 키를 안전하게 보관합니다'],
  ['Secrets', '시크릿'],
  ['Customize the Workbench', '워크벤치 맞춤 설정'],
  ['Your coding agent lives in a browser tab, with your site right next to it.', '브라우저 탭에서 코딩 에이전트와 작업하며 옆에서 사이트를 확인할 수 있습니다.'],
  ['Meridian keeps your keys safe and keeps an eye on every agent for you.', 'Meridian이 키를 안전하게 보관하고 각 에이전트의 상태를 확인합니다.'],
  ['Open a project folder', '프로젝트 폴더 열기'],
  ['Writing notes or posts with agents? A hub is a folder set up for that.', '허브는 에이전트와 함께 메모나 글을 작성할 수 있도록 설정한 폴더입니다.'],
  ['Create one', '허브 만들기'],
  ['Files or changes', '파일 또는 변경 사항'],
  ['Files', '파일'],
  ['Changes', '변경 사항'],
  ['New file', '새 파일'],
  ['Show hidden folders (.git, node_modules)', '숨김 폴더 표시 (.git, node_modules)'],
  ['Refresh', '새로고침'],
  ['Open a file from the tree', '파일 목록에서 파일을 여세요'],
  ['save', '저장'],
  ['New shell', '새 셸'],
  ['Images in this terminal', '이 터미널의 이미지'],
  ['Hide terminal', '터미널 숨기기'],
  ['Or start any agent or a shell from the toolbar above.', '위 도구 모음에서 에이전트나 셸을 시작할 수도 있습니다.'],
  ['Close panel', '패널 닫기'],
  ['Browser tools', '브라우저 도구'],
  ['Discard unsaved changes?', '저장하지 않은 변경 사항을 삭제할까요?'],
  ['Switching projects closes the open files.', '프로젝트를 전환하면 열려 있는 파일이 닫힙니다.'],
  ['Discard', '변경 사항 삭제'],
  ['New File…', '새 파일…'],
  ['New Folder…', '새 폴더…'],
  ['Rename…', '이름 변경…'],
  ['Move to Trash', '휴지통으로 이동'],
  ['Copy Path', '경로 복사'],
  ['New folder', '새 폴더'],
  ['In the project root', '프로젝트 최상위 폴더'],
  ['Rename', '이름 변경'],
  ['Your changes will be lost.', '변경 사항이 사라집니다.'],
  ['Don’t save', '저장 안 함'],
  ['Close', '닫기'],
  ['Stop and close', '중지하고 닫기'],
  ['Show terminal', '터미널 표시'],
  ['Open site', '사이트 열기'],
  ['Another address…', '다른 주소…'],
  ['More', '더 보기'],
  ['Open Folder…', '폴더 열기…'],
  ['New Hub…', '새 허브…'],
  ['Open Existing Folder as Hub…', '기존 폴더를 허브로 열기…'],
  ['Hub: Show Conventions and Recent Files', '허브 규칙 및 최근 파일 보기'],
  ['Secrets: Open Vault', '시크릿 보관소 열기'],
  ['Secrets: Add a Secret…', '보안 정보 추가…'],
  ['Secrets: Scan Project for Secret Files', '프로젝트에서 보안 정보 파일 찾기'],
  ['Customize Workbench with AI', 'AI로 워크벤치 맞춤 설정'],
  ['Customize: Looks, Plugins and Safe Mode', '맞춤 설정 · 모양, 플러그인 및 안전 모드'],
  ['Customize: Reload Customizations', '맞춤 설정 다시 불러오기'],
  ['Safe Mode: Turn Off (load customizations)', '안전 모드 끄기 (맞춤 설정 불러오기)'],
  ['Safe Mode: Turn On (no customizations)', '안전 모드 켜기 (맞춤 설정 사용 안 함)'],
  ['Terminal: New Shell', '터미널에서 새 셸 열기'],
  ['Type a command…', '명령어 입력…'],
  ['No matching commands', '일치하는 명령어가 없습니다'],
]);
// Simplified Chinese: one table keyed by the English, like the browser's own (zh_words.ts). wbZh()
// gives the Chinese of a text when the browser speaks it; a text built with values matches a
// pattern whose {1}, {2}… take them in the English order. Anything not here stays English.
const WB_ZH = /^zh(?:-(?:cn|sg|hans)(?:-.*)?)?$/i.test(WB_LANG);
const WB_ZH_TEXT = new Map([
  ["Not now", "以后再说"],
  ["Rename", "重命名"],
  ["Close", "关闭"],
  ["More", "更多"],
  ["Later", "稍后"],
  ["Cancel", "取消"],
  ["Copy link", "复制链接"],
  ["Done", "完成"],
  ["Remove from list", "从列表中移除"],
  ["Remove", "移除"],
  ["New chat", "新对话"],
  ["Chats", "对话"],
  ["Starting", "正在启动"],
  ["Context Insights", "上下文分析"],
  ["Clear", "清除"],
  ["Discard", "舍弃"],
  ["Copied", "已复制"],
  ["Delete", "删除"],
  ["Close (Esc)", "关闭 (Esc)"],
  ["Undo", "撤消"],
  ["Dismiss", "关闭"],
  ["Save", "保存"],
  ["Add…", "添加…"],
  ["Hide", "隐藏"],
  ["Edit", "编辑"],
  ["Sandbox", "沙盒"],
  ["Choose…", "选择…"],
  ["Add to Favorites", "添加到收藏"],
  ["Project", "项目"],
  ["Keep", "保留"],
  ["On", "开启"],
  ["Off", "关闭"],
  ["Add", "添加"],
  ["Advanced", "高级"],
  ["Show in Finder", "在 Finder 中显示"],
  ["Show in folder", "在文件夹中显示"],
  ["Connecting…", "正在连接…"],
  ["Not connected", "未连接"],
  ["Manage", "管理"],
  ["Resume", "继续"],
  ["Installed", "已安装"],
  ["Not installed", "未安装"],
  ["Ready", "就绪"],
  ["Sign in", "登录"],
  ["Install…", "安装…"],
  ["Workbench", "Workbench"],
  ["save", "保存"],
  ["Rename…", "重命名…"],
  ["Idle", "空闲"],
  ["en", "zh-CN"],
  ["Allow for agents", "为智能体允许"],
  ["Done, restart and retry", "已完成，重启并重试"],
  ["Agent permissions", "智能体权限"],
  ["Agents run under Meridian Agents, so macOS asks about it, not about each agent. One switch in System Settings covers them all and survives their updates.", "智能体都以 Meridian Agents 的身份运行，因此 macOS 只会询问它，而不会逐个询问智能体。在“系统设置”中打开一个开关即可覆盖全部智能体，且在它们更新后依然有效。"],
  ["Not available in this build.", "此版本不支持此功能。"],
  ["double-click", "双击"],
  ["Mark as Read", "标记为已读"],
  ["Mark as Unread", "标记为未读"],
  ["Unmute", "取消静音"],
  ["Mute", "静音"],
  ["Restart session", "重启会话"],
  ["Restart shell", "重启 shell"],
  ["Open on phone", "在手机上打开"],
  ["Chat settings…", "对话设置…"],
  ["NEW", "新"],
  ["Open on your phone", "在你的手机上打开"],
  ["Turn on and show the code", "开启并显示二维码"],
  ["Waiting for Claude Code’s link…", "正在等待 Claude Code 的链接…"],
  ["Point the phone camera", "用手机摄像头扫描"],
  ["Claude Code hasn’t shown this chat’s link yet. Type /remote-control in the chat to see it.", "Claude Code 尚未显示此对话的链接。在对话中输入 /remote-control 即可查看。"],
  ["That chat has ended", "该对话已结束"],
  ["The file is in the chat’s prompt", "该文件已在对话的提示词中"],
  ["What this chat changed", "此对话做出的更改"],
  ["Own copy of the project", "独立的项目副本"],
  ["Its site isn’t running", "其网站未在运行"],
  ["Open next to the chat", "在对话旁打开"],
  ["Bring changes into the project…", "将更改并入项目…"],
  ["Merge", "合并"],
  ["Open pull request", "创建 PR"],
  ["Keep the copy", "保留副本"],
  ["Delete copy and changes", "删除副本及更改"],
  ["Delete the copy", "删除副本"],
  ["Open a project first", "请先打开一个项目"],
  ["Find a chat or start one…", "查找或新建对话…"],
  ["Its running chats will be closed. The folder and its files stay as they are.", "其正在运行的对话将被关闭。文件夹及其中的文件保持不变。"],
  ["Add a repository", "添加仓库"],
  ["Don’t bring programs back here", "不在此处恢复程序"],
  ["Programs in this chat won’t come back after a restart", "重启后，此对话中的程序将不会恢复"],
  ["Muted", "已静音"],
  ["Unread", "未读"],
  ["Agent sessions", "智能体会话"],
  ["Sessions", "会话"],
  ["Exited", "已退出"],
  ["Shell", "Shell"],
  ["Agent", "智能体"],
  ["No sessions running. Start one with + or from the toolbar.", "没有正在运行的会话。点击 + 或通过工具栏新建一个。"],
  ["Open a project to start a session.", "打开一个项目以开始会话。"],
  ["Usage", "用量"],
  ["Read the session again", "重新读取会话"],
  ["Usage limits", "用量限额"],
  ["Context window", "上下文窗口"],
  ["Free space", "剩余空间"],
  ["Insights", "洞察"],
  ["Reading the session…", "正在读取会话…"],
  ["Where the usage went", "用量去向"],
  ["Click a bar or drag across several to see the turns and what made them cost.", "点击一个柱形，或拖动选择多个，即可查看各轮对话及其消耗来源。"],
  ["No turns of the main session here.", "此处没有主会话的对话轮次。"],
  ["New chat started with the fix", "已新建对话来进行修复"],
  ["Ignored for this project · undo in Customize", "已在此项目中忽略 · 可在“自定义”中撤销"],
  ["Project health: how this project is set up for Claude Code", "项目健康度：此项目针对 Claude Code 的配置情况"],
  ["Checked again", "已重新检查"],
  ["Remove this comment", "移除此评论"],
  ["What should change here?", "这里应该改什么？"],
  ["Comment", "评论"],
  ["Start a chat to send them", "新建对话以发送这些评论"],
  ["Review chat started", "已开始审查对话"],
  ["No chat to send it to", "没有可发送的对话"],
  ["Send to which chat?", "发送到哪个对话？"],
  ["Open on GitHub", "在 GitHub 上打开"],
  ["Reviewing…", "正在审查…"],
  ["Review again", "重新审查"],
  ["Review with Claude", "使用 Claude 审查"],
  ["Close the pull request", "关闭 PR"],
  ["Reading the pull request…", "正在读取 PR…"],
  ["Claude’s review", "Claude 的审查"],
  ["Nothing found.", "未发现问题。"],
  ["Send to a chat", "发送到对话"],
  ["Review", "审查"],
  ["Changes", "更改"],
  ["Staging…", "正在暂存…"],
  ["Unstaging…", "正在取消暂存…"],
  ["The file is not in git: it goes to the Trash.", "该文件不受 git 管理：它将被移到废纸篓。"],
  ["This brings back the last committed version. It can’t be undone.", "这会恢复到上次提交的版本。此操作无法撤销。"],
  ["Move to Trash", "移到废纸篓"],
  ["Discarding…", "正在放弃…"],
  ["Write a commit message", "填写提交信息"],
  ["Committing…", "正在提交…"],
  ["Committed", "已提交"],
  ["New Branch…", "新建分支…"],
  ["New branch name", "新分支名称"],
  ["A name like fix-login", "例如 fix-login"],
  ["Creating the branch…", "正在创建分支…"],
  ["Switching…", "正在切换…"],
  ["Pulling…", "正在拉取…"],
  ["Pulled", "已拉取"],
  ["Pushing…", "正在推送…"],
  ["Pushed", "已推送"],
  ["Creating the pull request…", "正在创建 PR…"],
  ["Open File", "打开文件"],
  ["Close the diff", "关闭差异"],
  ["Modified", "已修改"],
  ["Added", "已添加"],
  ["Deleted", "已删除"],
  ["Renamed", "已重命名"],
  ["Untracked", "未跟踪"],
  ["Conflict", "冲突"],
  ["Type changed", "类型已更改"],
  ["Unstage", "取消暂存"],
  ["Discard changes", "放弃更改"],
  ["Stage", "暂存"],
  ["Not committed", "未提交"],
  ["This branch", "此分支"],
  ["Reading the repository…", "正在读取仓库…"],
  ["This folder isn’t a git repository.", "此文件夹不是 git 仓库。"],
  ["Initialize Repository", "初始化仓库"],
  ["Initializing…", "正在初始化…"],
  ["The current branch", "当前分支"],
  ["Switch or create a branch", "切换或新建分支"],
  ["Pull", "拉取"],
  ["Push", "推送"],
  ["Publish this branch (git push --set-upstream origin)", "发布此分支 (git push --set-upstream origin)"],
  ["Viewing only: this repository is outside the project.", "仅供查看：此仓库位于项目之外。"],
  ["No main branch to compare with.", "没有可供比较的主分支。"],
  ["This branch has no commits of its own.", "此分支没有自己的提交。"],
  ["Commit", "提交"],
  ["Commit All", "全部提交"],
  ["Unstage all", "全部取消暂存"],
  ["Stage all", "全部暂存"],
  ["Staged", "已暂存"],
  ["No changes.", "没有更改。"],
  ["Pull requests", "PR"],
  ["Create a pull request for this branch (gh pr create --fill)", "为此分支创建 PR (gh pr create --fill)"],
  ["Loading…", "正在加载…"],
  ["No open pull requests.", "没有未关闭的 PR。"],
  ["Recent commits", "最近的提交"],
  ["Open this chat", "打开此对话"],
  ["Nothing this chat changed is left uncommitted.", "此对话做出的更改都已提交。"],
  ["Other changes", "其他更改"],
  ["Hide these images", "隐藏这些图片"],
  ["Zoom out (−)", "缩小 (−)"],
  ["Fit (0)", "适应 (0)"],
  ["Fit", "适应"],
  ["Zoom in (+)", "放大 (+)"],
  ["Copy Image", "复制图片"],
  ["Copy Path", "复制路径"],
  ["Could not copy", "无法复制"],
  ["Nothing to paste", "没有可粘贴的内容"],
  ["Familiar", "熟悉"],
  ["Like a desktop code editor: files on the left, tabs on top, the terminal below, a status bar.", "类似桌面代码编辑器：左侧是文件，顶部是标签页，下方是终端，还有状态栏。"],
  ["Calm", "柔和"],
  ["Soft: a regular font in the editor, warm colours, rounded corners. Light or dark, as Meridian is.", "柔和：编辑器使用常规字体，暖色调，圆角。浅色或深色跟随 Meridian。"],
  ["Minimal", "极简"],
  ["The editor and the agents: no status bar, hairline borders, the file tools on hover.", "只有编辑器和智能体：没有状态栏，细线边框，悬停时显示文件工具。"],
  ["Your own look", "你的自定义外观"],
  ["Back to your own look", "恢复你的自定义外观"],
  ["Safe Mode: customizations are off", "安全模式：自定义内容已关闭"],
  ["Review…", "查看…"],
  ["Customize", "自定义"],
  ["New — approve it to run it", "新增 — 批准后才会运行"],
  ["Failed to load", "加载失败"],
  ["Claude looks over your uncommitted changes", "Claude 会检查你未提交的更改"],
  ["Review changes", "审查更改"],
  ["Type a command…", "输入命令…"],
  ["No matching commands", "没有匹配的命令"],
  ["Hub", "Hub"],
  ["Secrets", "机密"],
  ["Edit secret", "编辑机密"],
  ["Add a secret", "添加机密"],
  ["Name", "名称"],
  ["Value", "值"],
  ["(leave empty to keep the current value)", "（留空则保留当前值）"],
  ["Available in", "适用范围"],
  ["This project only", "仅此项目"],
  ["All projects", "所有项目"],
  ["Note — where it’s used", "备注 — 用在何处"],
  ["Pass to sandboxed agents in this project by default", "默认传递给此项目中的沙盒智能体"],
  ["(project secrets only)", "（仅限项目机密）"],
  ["Encrypted with your system’s secure storage. It reaches terminals and agents that Meridian starts on this computer as the environment variable of this name — never as text in files or chat. Sandboxes only get the secrets you pick when you start one.", "使用系统的安全存储加密。Meridian 在此电脑上启动的终端和智能体会以同名环境变量的形式获取它 — 绝不会以文本形式出现在文件或对话中。沙盒只会获得你在启动时选择的机密。"],
  ["Add to vault", "添加到保险库"],
  ["Secrets vault", "机密保险库"],
  ["API keys and tokens, encrypted with your system’s secure storage. Terminals and agents started here get them as environment variables; agents never see them as text.", "API 密钥和令牌，使用系统的安全存储加密。在此启动的终端和智能体会以环境变量的形式获取它们；智能体永远看不到其文本。"],
  ["No secrets yet. Paste a key into a terminal and Meridian will offer to store it, or click Add.", "还没有机密。将机密粘贴到终端中，Meridian 会提示你保存它；也可以点击“添加”。"],
  ["Reveal", "显示"],
  ["Show the value for 20 seconds", "显示值 20 秒"],
  ["Terminals started from now on won’t get it. This can’t be undone.", "此后启动的终端将无法获取它。此操作无法撤销。"],
  ["Secret files in this project", "此项目中的机密文件"],
  ["Rescan", "重新扫描"],
  ["None found (.env, keys, credentials files).", "未找到（.env、密钥、凭据文件）。"],
  ["Move to vault", "移入保险库"],
  ["Agents can read this file. Keep it out of the project if you can.", "智能体可以读取此文件。如有可能，请将其移出项目。"],
  ["New or changed secrets reach terminals started after you save. Claude Code sessions started here also ask you before reading .env, keys or credentials files. File tools are checked by path (symlinks resolved); shell commands only by a name match — a command that reads a secret indirectly isn’t caught.", "新增或更改的机密仅对保存后启动的终端生效。在此启动的 Claude Code 会话在读取 .env、机密或凭据文件前也会先询问你。文件工具按路径检查（会解析符号链接）；shell 命令仅按名称匹配 — 间接读取机密的命令无法被拦截。"],
  ["No secret files found", "未找到机密文件"],
  ["This looks like a secret", "这看起来像是机密"],
  ["Paste anyway", "仍然粘贴"],
  ["Save &amp; paste reference", "保存并粘贴引用"],
  ["Replaces the stored value with this name.", "将替换同名的已存储值。"],
  ["Sandbox network on (needed for Claude Code / Codex to reach their APIs)", "沙盒网络已开启（Claude Code / Codex 需要它来访问其 API）"],
  ["Sandbox network off — containers start with no network", "沙盒网络已关闭 — 容器启动时没有网络"],
  ["Checking for Docker…", "正在检查 Docker…"],
  ["Run agents in a container — install OrbStack or Docker Desktop", "在容器中运行智能体 — 请安装 OrbStack 或 Docker Desktop"],
  ["Docker is installed but not running", "Docker 已安装但未运行"],
  ["Run Claude Code, Codex or a shell in a Docker sandbox", "在 Docker 沙盒中运行 Claude Code、Codex 或 shell"],
  ["Run agents in a sandbox", "在沙盒中运行智能体"],
  ["Install OrbStack or Docker Desktop to run Claude Code, Codex or a shell in a container that only sees this project — no home folder, no SSH keys, no Docker socket.", "安装 OrbStack 或 Docker Desktop，即可在只能看到此项目的容器中运行 Claude Code、Codex 或 shell — 无法访问主文件夹、SSH 密钥或 Docker socket。"],
  ["Get OrbStack", "获取 OrbStack"],
  ["Docker isn’t running", "Docker 未运行"],
  ["Start OrbStack or Docker Desktop, then check again.", "请启动 OrbStack 或 Docker Desktop，然后重新检查。"],
  ["Check again", "重新检查"],
  ["Network access", "网络访问"],
  ["(on by default: agents need it to reach their API — it also lets them reach any site)", "（默认开启：智能体需要它来访问其 API — 这也会让它们能访问任何网站）"],
  ["Used by sandboxed agents", "供沙盒智能体使用"],
  ["New hub", "新建 Hub"],
  ["A folder for your posts, notes or code that you work on with agents. Meridian creates the structure, AGENTS.md / CLAUDE.md conventions and a git repository.", "一个文件夹，存放你和智能体一起处理的文章、笔记或代码。Meridian 会创建目录结构、AGENTS.md / CLAUDE.md 约定和 git 仓库。"],
  ["Location", "位置"],
  ["Not chosen", "未选择"],
  ["Template", "模板"],
  ["Initialize a git repository", "初始化 git 仓库"],
  ["Add a starter Claude Code skill (.claude/skills/)", "添加一个入门 Claude Code 技能 (.claude/skills/)"],
  ["Create hub", "创建 Hub"],
  ["Give the hub a name", "为 Hub 命名"],
  ["Choose where to create it", "选择创建位置"],
  ["Pin to sidebar", "固定到侧边栏"],
  ["Pin this workbench tab in the sidebar", "将此 Workbench 标签页固定到侧边栏"],
  ["Create AGENTS.md + CLAUDE.md", "创建 AGENTS.md + CLAUDE.md"],
  ["Agents read these conventions before working here. Click a heading to jump to it.", "智能体在此工作前会阅读这些约定。点击标题即可跳转。"],
  ["Claude Code skills", "Claude Code 技能"],
  ["Recent files", "最近的文件"],
  ["No files yet.", "还没有文件。"],
  ["Start Claude Code here", "在此启动 Claude Code"],
  ["Refresh", "刷新"],
  ["Turn off Safe Mode", "关闭安全模式"],
  ["Claude Code isn’t installed — install it, or edit the files here yourself", "Claude Code 未安装 — 请安装它，或在此自行编辑文件"],
  ["Safe Mode off — customizations loaded", "安全模式已关闭 — 已加载自定义内容"],
  ["Safe Mode on — no plugins, user.css or settings.json", "安全模式已开启 — 不加载插件、user.css 或 settings.json"],
  ["Reload the Workbench to stop plugins?", "要重新加载 Workbench 以停止插件吗？"],
  ["Reload now", "立即重新加载"],
  ["Safe Mode on. Reload the Workbench to fully stop plugins that already ran.", "安全模式已开启。重新加载 Workbench 以完全停止已运行的插件。"],
  ["Safe Mode", "安全模式"],
  ["Customizations are off (Safe Mode). Click to manage.", "自定义内容已关闭（安全模式）。点击进行管理。"],
  ["Write yourself a plugin right here…", "直接在这里为自己编写插件…"],
  ["e.g. a “Run tests” button", "例如一个“运行测试”按钮"],
  ["e.g. a checklist on the right", "例如右侧的一个清单"],
  ["e.g. a “Deploy” button: npm run deploy", "例如一个“部署”按钮：npm run deploy"],
  ["e.g. a colour palette that copies hex", "例如一个可复制十六进制色值的调色板"],
  ["Plugin", "插件"],
  ["Style", "样式"],
  ["Setting", "设置"],
  ["Your own styles (user.css)", "你的自定义样式 (user.css)"],
  ["Your own settings (settings.json)", "你的自定义设置 (settings.json)"],
  ["Meridian example", "Meridian 示例"],
  ["Customization changed", "自定义已更改"],
  ["Use it", "使用"],
  ["Show in Customize", "在自定义中显示"],
  ["My change", "我的更改"],
  ["Nothing was added; Claude Code’s answer is in its terminal", "没有添加任何内容；Claude Code 的回答在它的终端中"],
  ["Example", "示例"],
  ["Plugin name", "插件名称"],
  ["Hide what it changes", "隐藏它更改的内容"],
  ["Show what it changes", "显示它更改的内容"],
  ["Undo this change", "撤销此更改"],
  ["Open its code", "打开它的代码"],
  ["Off — click to turn on", "已关闭 — 点击开启"],
  ["On — click to turn off", "已开启 — 点击关闭"],
  ["This plugin didn’t register anything", "此插件未注册任何内容"],
  ["Allow…", "允许…"],
  ["New or changed code: Meridian asks you once before it runs", "新的或更改过的代码：Meridian 会在运行前询问你一次"],
  ["Claude Code is writing it…", "Claude Code 正在编写…"],
  ["Stop waiting (Claude Code keeps its terminal)", "停止等待（Claude Code 保留其终端）"],
  ["Write yourself a plugin", "为自己编写一个插件"],
  ["Customizing is unavailable right now.", "暂时无法自定义。"],
  ["As it was", "原样"],
  ["Your changes", "你的更改"],
  ["Safe Mode is on: none of your changes apply.", "安全模式已开启：你的所有更改均不生效。"],
  ["Everything lives in one folder: plugins/ (add-ons, one file each), user.css (styles), settings.json (fonts, theme, layout), AGENTS.md (instructions for the AI) and API.md (the reference). You can edit them yourself.", "所有内容都在一个文件夹中：plugins/（附加组件，每个一个文件）、user.css（样式）、settings.json（字体、主题、布局）、AGENTS.md（给 AI 的说明）和 API.md（参考文档）。你可以自行编辑它们。"],
  ["Open folder", "打开文件夹"],
  [" — start without plugins, user.css and settings.json. Use it if an add-on breaks the Workbench.", " — 不加载插件、user.css 和 settings.json 启动。如果某个附加组件导致 Workbench 出错，请使用此模式。"],
  ["Open Customize", "打开自定义"],
  ["Only this project is visible to it, nothing else on this computer.", "它只能看到此项目，看不到这台电脑上的其他任何内容。"],
  ["It hit its plan’s limit. When the limit resets, Meridian types “continue” and it goes on.", "已达到其套餐的用量限额。限额重置后，Meridian 会输入“continue”让它继续。"],
  ["Claude Code asks before it reads .env, keys or credentials files.", "Claude Code 在读取 .env、密钥或凭据文件前会先询问。"],
  ["Turn it on to continue this session on your phone or at claude.ai/code.", "开启后可在手机上或 claude.ai/code 继续此会话。"],
  ["Claude Code is connecting it; the tab’s RC fills in when it’s on.", "Claude Code 正在连接；连接后标签页上的 RC 标记会变为实心。"],
  ["Continue this session on your phone (the Claude app) or at claude.ai/code.", "在手机（Claude 应用）上或 claude.ai/code 继续此会话。"],
  [" It can be switched after the session’s first answer.", " 会话收到第一个回答后即可切换。"],
  [" Switching restarts the session where it left off.", " 切换会从中断处重新启动会话。"],
  ["This session can’t see or use the browser.", "此会话无法查看或使用浏览器。"],
  ["Session settings: account, browser tools, permissions, secrets", "会话设置：账户、浏览器工具、权限、机密信息"],
  ["Browser tools: full control, it acts in the browser without asking", "浏览器工具：完全控制，它会直接在浏览器中操作而不询问"],
  ["Bypass: it runs commands and changes files without asking", "绕过：它会直接运行命令和更改文件而不询问"],
  ["Session settings", "会话设置"],
  ["Turn Remote Control on", "开启远程控制"],
  ["Turn Remote Control off", "关闭远程控制"],
  ["Usage limit", "用量限额"],
  ["Guarded", "受保护"],
  ["Secret files", "机密文件"],
  ["Vault secrets", "保管库中的机密"],
  ["Remote Control", "远程控制"],
  ["Permissions", "权限"],
  ["Default", "默认"],
  ["Account", "账户"],
  ["Screen Recording", "屏幕录制"],
  ["Accessibility", "辅助功能"],
  ["Files and Folders", "文件和文件夹"],
  ["Full Disk Access", "完全磁盘访问权限"],
  ["Automation", "自动化"],
  ["Screenshots of other apps or the desktop (screencapture).", "截取其他应用或桌面的屏幕截图（screencapture）。"],
  ["Clicking and typing in other apps (osascript System Events).", "在其他应用中点击和输入（osascript System Events）。"],
  ["Your Desktop, Documents and Downloads folders (screenshots, for one). macOS asks for each the first time.", "你的桌面、文稿和下载文件夹（例如截图）。macOS 会在首次访问每个文件夹时询问。"],
  ["Reading Mail, Messages, Safari data and other protected folders.", "读取邮件、信息、Safari 数据及其他受保护的文件夹。"],
  ["Telling other apps what to do with AppleScript. macOS asks for each app the first time.", "通过 AppleScript 控制其他应用。macOS 会在首次控制每个应用时询问。"],
  ["Asks per app", "按应用询问"],
  ["Agents can", "智能体已允许"],
  ["Needed now", "现在需要"],
  ["Asks per folder", "按文件夹询问"],
  ["Agents can use this browser", "智能体可以使用此浏览器"],
  ["Show its chats", "显示其对话"],
  ["Hide its chats", "隐藏其对话"],
  ["Claude Code’s own list…", "Claude Code 自己的列表…"],
  ["Don’t continue", "不继续"],
  ["Enter an http(s) URL, e.g. http://localhost:3000", "请输入 http(s) 网址，例如 http://localhost:3000"],
  ["Invalid name", "名称无效"],
  ["Keep it as it is now", "保持当前状态"],
  ["Keep mine", "保留我的"],
  ["Load disk version", "加载磁盘上的版本"],
  ["More in Settings › AI", "更多设置见“设置 › AI”"],
  ["No sessions in this project yet", "此项目中还没有会话"],
  ["Pick up a recent Claude Code session in this project", "继续此项目中最近的 Claude Code 会话"],
  ["Recent", "最近"],
  ["Restart this session in another permission mode", "以其他权限模式重新启动此会话"],
  ["Restart with bypass permissions?", "以绕过权限模式重新启动？"],
  ["Restore as it was", "恢复原样"],
  ["Resume Claude Code", "恢复 Claude Code"],
  ["Resume Claude Code…", "恢复 Claude Code…"],
  ["Resume a recent Claude Code session", "恢复最近的 Claude Code 会话"],
  ["Start", "开始"],
  ["Start an agent in this project", "在此项目中启动智能体"],
  ["Symlink", "符号链接"],
  ["Symlink to a location outside the project — not opened", "指向项目外部位置的符号链接 — 未打开"],
  ["The editor failed to load", "编辑器加载失败"],
  ["This file changed on disk while you have unsaved edits.", "你有未保存的编辑时，此文件在磁盘上被更改了。"],
  ["This file was deleted on disk. Save to recreate it.", "此文件已在磁盘上被删除。保存即可重新创建。"],
  ["Checking…", "正在检查…"],
  ["Installing…", "正在安装…"],
  ["Install", "安装"],
  ["OK", "确定"],
  ["Agents on this computer", "这台电脑上的智能体"],
  ["The folder and everything in it can be restored from the Trash.", "该文件夹及其中的所有内容都可以从废纸篓中恢复。"],
  ["You can restore it from the Trash.", "你可以从废纸篓中恢复它。"],
  ["Switch project", "切换项目"],
  ["No project", "没有项目"],
  ["Start an agent", "启动智能体"],
  ["Plugin buttons", "插件按钮"],
  ["Open your dev server next to the workbench", "在 Workbench 旁打开你的开发服务器"],
  ["Preview URL", "预览网址"],
  ["Preview", "预览"],
  ["Panels", "面板"],
  ["Hub: conventions and recent files", "Hub：约定和最近的文件"],
  ["Your keys, kept safe for agents", "你的密钥，为智能体安全保管"],
  ["Customize the Workbench", "自定义 Workbench"],
  ["Your coding agent lives in a browser tab, with your site right next to it.", "你的编程智能体就在浏览器标签页中，你的网站就在它旁边。"],
  ["Meridian keeps your keys safe and keeps an eye on every agent for you.", "Meridian 会为你妥善保管密钥，并留意每个智能体。"],
  ["Open a project folder", "打开项目文件夹"],
  ["Writing notes or posts with agents? A hub is a folder set up for that.", "要和智能体一起写笔记或文章？Hub就是为此设置好的文件夹。"],
  ["Create one", "创建一个"],
  ["Files or changes", "文件或更改"],
  ["Files", "文件"],
  ["New file", "新建文件"],
  ["Show hidden folders (.git, node_modules)", "显示隐藏文件夹（.git、node_modules）"],
  ["Open a file from the tree", "从文件树中打开文件"],
  ["New shell", "新建 shell"],
  ["Images in this terminal", "此终端中的图片"],
  ["Hide terminal", "隐藏终端"],
  ["Or start any agent or a shell from the toolbar above.", "也可以从上方工具栏启动任意智能体或 shell。"],
  ["Close panel", "关闭面板"],
  ["Browser tools", "浏览器工具"],
  ["Discard unsaved changes?", "放弃未保存的更改？"],
  ["Switching projects closes the open files.", "切换项目会关闭已打开的文件。"],
  ["New File…", "新建文件…"],
  ["New Folder…", "新建文件夹…"],
  ["New folder", "新建文件夹"],
  ["In the project root", "在项目根目录中"],
  ["Your changes will be lost.", "你的更改将会丢失。"],
  ["Don’t save", "不保存"],
  ["Stop and close", "停止并关闭"],
  ["Show terminal", "显示终端"],
  ["Open site", "打开网站"],
  ["Another address…", "其他地址…"],
  ["Open Folder…", "打开文件夹…"],
  ["New Hub…", "新建Hub…"],
  ["Open Existing Folder as Hub…", "将现有文件夹作为Hub打开…"],
  ["Hub: Show Conventions and Recent Files", "Hub：显示约定和最近的文件"],
  ["Secrets: Open Vault", "机密：打开保管库"],
  ["Secrets: Add a Secret…", "机密：添加机密…"],
  ["Secrets: Scan Project for Secret Files", "机密：扫描项目中的机密文件"],
  ["Customize Workbench with AI", "用 AI 自定义 Workbench"],
  ["Customize: Looks, Plugins and Safe Mode", "自定义：外观、插件和安全模式"],
  ["Customize: Reload Customizations", "自定义：重新加载自定义内容"],
  ["Safe Mode: Turn Off (load customizations)", "安全模式：关闭（加载自定义内容）"],
  ["Safe Mode: Turn On (no customizations)", "安全模式：开启（不加载自定义内容）"],
  ["Terminal: New Shell", "终端：新建 shell"],
  ["Couldn’t open System Settings", "无法打开“系统设置”"],
  ["What “Allow for agents” does", "“为智能体允许”的作用"],
  ["macOS gives it to chats as they start: new chats have it, and this one starts again where it left off when you click Done.", "macOS 会在对话启动时授予权限：新对话会拥有它；点击“完成”后，此对话会从中断处重新开始。"],
  ["Jump to chat", "跳转到对话"],
  ["Usage limits and Context Insights (the limits show after a Claude Code session’s first answer)", "用量限额和上下文分析（用量限额会在 Claude Code 会话收到第一个回答后显示）"],
  ["Health", "健康状况"],
  ["All fine", "一切正常"],
  ["No checks", "没有检查"],
  ["Needs permission", "需要权限"],
  ["Asks you something", "向你提问"],
  ["Error: the turn failed", "错误：本轮失败"],
  ["Error: its last step failed", "错误：最后一步失败"],
  ["Working", "工作中"],
  ["ru", "ru"],
  ["e.g. deploy script, Claude in sandbox", "例如：部署脚本、沙盒中的 Claude"],
  ["project", "项目"],
  ["all projects", "所有项目"],
  ["Only <b>this project</b> is mounted (read-write, at /workspace) — except .git, .claude, .vscode and other files your computer runs automatically, which are read-only. No home folder, no Docker socket, non-root user, 2 CPUs / 4 GB. You pick which vault secrets go in each time.", "只挂载<b>此项目</b>（可读写，位于 /workspace）— 但 .git、.claude、.vscode 以及其他会被你的电脑自动运行的文件为只读。不含主文件夹，不含 Docker socket，非 root 用户，2 个 CPU / 4 GB。每次都由你选择要放入哪些保管库机密。"],
  ["Start sandbox", "启动沙盒"],
  ["e.g. ⌘⌥T opens a new terminal", "例如：⌘⌥T 打开新终端"],
  ["e.g. Ctrl+Alt+T opens a new terminal", "例如：Ctrl+Alt+T 打开新终端"],
  ["Ask before acting", "执行前询问"],
  ["It asks before it runs commands or changes files.", "它在运行命令或更改文件前会先询问。"],
  ["Accept file edits", "接受文件编辑"],
  ["It changes files without asking, and asks before running commands.", "它会直接更改文件，但在运行命令前会询问。"],
  ["Auto", "自动"],
  ["Claude Code decides what is safe to run; it asks about the rest.", "Claude Code 判断哪些内容可以安全运行，其余的会询问。"],
  ["Bypass: never ask", "绕过：从不询问"],
  ["It runs commands and changes files without asking.", "它会直接运行命令和更改文件，不会询问。"],
  ["Plan only", "仅计划"],
  ["It reads and plans, and changes nothing until you approve the plan.", "它只读取和制定计划，在你批准计划前不做任何更改。"],
  ["Don’t ask", "不询问"],
  ["It does only what is allowed in advance and skips the rest.", "它只执行预先允许的操作，跳过其余操作。"],
  ["Open folder…", "打开文件夹…"],
  ["Off: agents started here can’t see or touch your tabs.", "关闭：在此启动的智能体无法查看或操作你的标签页。"],
  ["\u001b[2mSecret-file guard: Meridian asks before Claude Code reads .env, keys or credentials (file tools by path; shell commands only by a name match, so it is a safety net, not a wall).\u001b[0m", "\u001b[2m机密文件保护：Claude Code 读取 .env、机密或凭据前，Meridian 会先询问（文件工具按路径判断；shell 命令仅按名称匹配，因此这是一道安全网，而非一堵墙）。\u001b[0m"],
  ["Last time: ", "上次："],
]);
const WB_ZH_PATTERNS = [
  ["Only the checked secrets are passed into this container (as environment variables of the agent, not visible in <code>docker inspect</code>). Network is <b>{}</b>{}.", "只有勾选的机密会传入此容器（作为智能体的环境变量，在 <code>docker inspect</code> 中不可见）。网络为 <b>{1}</b>{2}。"],
  ["“{}” tried and macOS said no. Agents in the Workbench run as their own program, so what you allowed Meridian doesn’t reach them; they need their own switch.", "“{1}”尝试过了，但 macOS 拒绝了。Workbench 中的智能体作为独立程序运行，所以你给 Meridian 的授权对它们无效；它们需要单独的开关。"],
  ["It ran as {} account (now {}; Resume lists each account’s sessions, and a space’s account is set in Settings › AI).", "它上次以 {1} 账户运行（现在为 {2}；“恢复”会列出每个账户的会话，空间的账户可在“设置 › AI”中设置）。"],
  ["\u001b[2mMeridian browser tools are connected for this session (access: {} — change it in Settings → AI).\u001b[0m", "\u001b[2m此会话已连接 Meridian 浏览器工具（访问权限：{1} — 可在“设置 → AI”中更改）。\u001b[0m"],
  ["Pasting it into {} puts it in the scrollback{}. Store it in the vault and paste a reference instead?", "粘贴到 {1} 会使其留在滚动记录中{2}。要将其存入保管库并改为粘贴引用吗？"],
  ["{} One switch covers Claude Code, Codex and the rest, and it survives their updates.", "{1} 一个开关即可涵盖 Claude Code、Codex 及其他智能体，并且在它们更新后依然有效。"],
  ["Add {} to the vault (Secrets panel) so the CLI can sign in inside the container.", "将 {1} 添加到保管库（机密面板），以便 CLI 可以在容器内登录。"],
  ["Resumed with {}: the account this session’s history is under, not this space’s.", "已使用 {1} 恢复：这是此会话历史记录所属的账户，而非此空间的账户。"],
  ["Runs as {}’s own sign-in. A space can pick another account in Settings › AI.", "使用 {1} 自己的登录运行。空间可以在“设置 › AI”中选择其他账户。"],
  ["{}’s installer needs {}, which isn’t on this computer: opens its install page", "{1} 的安装程序需要 {2}，但这台电脑上没有：将打开其安装页面"],
  ["git isn’t installed on this computer. Install it{} to use Source Control.", "此电脑上未安装 git。请安装{1}后再使用源代码管理。"],
  ["\u001b[2mVault: {} {} set in this session’s environment (values hidden).\u001b[0m", "\u001b[2m保管库：已在此会话的环境中设置 {1} {2}（值已隐藏）。\u001b[0m"],
  ["Runs as your {} account: this space’s choice in Settings › AI.", "以你的 {1} 账户运行：这是此空间在“设置 › AI”中的选择。"],
  ["Your site from the terminal ({}) — opens next to the Workbench", "来自终端的你的网站（{1}）— 在 Workbench 旁打开"],
  ["First start builds {} (a few minutes, shown in the terminal).", "首次启动会构建 {1}（需要几分钟，进度显示在终端中）。"],
  ["Browser tools were “{}” (now “{}”; change it in Settings › AI).", "浏览器工具上次为“{1}”（现在为“{2}”；可在“设置 › AI”中更改）。"],
  ["System Settings opened · switch on Meridian Agents under {}", "已打开“系统设置” · 请在{1}下开启 Meridian Agents"],
  ["Passed in as environment variables, values hidden: {}.", "已作为环境变量传入，值已隐藏：{1}。"],
  ["Opens System Settings › Privacy &amp; Security › {}.", "打开“系统设置” › “隐私与安全性” › {1}。"],
  ["Restarted the chat with {} on; told it to try again", "已在开启{1}的情况下重新启动对话，并让它重试"],
  ["Chat closed · copy deleted (branch {} stays in git)", "对话已关闭 · 项目副本已删除（分支 {1} 保留在 git 中）"],
  ["{} For all agents: change it in Settings › AI.", "{1} 对所有智能体生效：可在“设置 › AI”中更改。"],
  ["Told the agent: {} is on, try again", "已告知智能体：{1}已开启，请重试"],
  ["Press {} to switch to this chat", "按 {1} 切换到此对话"],
  ["Stage the files “{}” changed", "暂存“{1}”更改的文件"],
  ["Add the example plugin “{}”", "添加示例插件“{1}”"],
  ["{} check{} running · {} passed", "{1} 项检查{2}正在运行 · {3} 项已通过"],
  ["Runs {} in a terminal here", "在此处的终端中运行 {1}"],
  ["Close “{}” without saving?", "不保存就关闭“{1}”？"],
  ["Pasted into “{}”’s prompt", "已粘贴到“{1}”的提示词中"],
  ["Session settings ({} on)", "会话设置（已开启 {1}）"],
  ["Move “{}” to the Trash?", "将“{1}”移到废纸篓？"],
  ["Merged into {} · {} file{}", "已合并到 {1} · {2} 个文件{3}"],
  ["Needs permission · {}", "需要权限 · {1}"],
  ["Opened {} next to “{}”", "已在“{2}”旁打开 {1}"],
  ["{} of {} check{} failing", "{2} 项检查{3}中有 {1} 项失败"],
  ["Needs permission: {}", "需要权限：{1}"],
  ["Show the copy in {}", "在{1}中显示项目副本"],
  ["{} ready for review", "{1} 待审核"],
  ["Couldn’t merge: {}", "无法合并：{1}"],
  ["Image {} is ready.", "镜像 {1} 已就绪。"],
  ["{} in this session", "此会话中的{1}"],
  ["An agent needs {}", "智能体需要{1}"],
  ["Jump to chat ({})", "跳转到对话（{1}）"],
  ["{}/{} checks passed", "{1}/{2} 项检查已通过"],
  ["Changed by “{}”", "由“{1}”更改"],
  ["Open its site{}", "打开其网站{1}"],
  ["Resumed with {}", "已使用 {1} 恢复"],
  [" Meridian: {}.", " Meridian：{1}。"],
  ["Secrets for {}", "{1} 的机密"],
  ["Installing {}…", "正在安装 {1}…"],
  ["Changes on {}{}", "{1}{2} 上的更改"],
  ["Run {} again", "再次运行 {1}"],
  ["More for {}", "{1} 的更多选项"],
  ["Ended · {}", "已结束 · {1}"],
  ["Result: {}{}", "结果：{1}{2}"],
  ["Delete {}?", "删除 {1}？"],
  ["Added “{}”", "已添加“{1}”"],
  ["Asks: {}", "询问：{1}"],
  ["needs {}", "需要 {1}"],
  ["Start {}", "启动 {1}"],
  ["Open {}", "打开 {1}"],
  ["In {}/", "在 {1}/ 中"],
].map(([key, zh]) => [new RegExp('^' + key.split('{}').map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('([\\s\\S]*?)') + '$'), zh]);
function wbZh(en) {
  if (!WB_ZH || typeof en !== 'string') return en;
  const known = WB_ZH_TEXT.get(en);
  if (known !== undefined) return known;
  for (const [re, zh] of WB_ZH_PATTERNS) {
    const m = en.match(re);
    if (m) return zh.replace(/\{(\d+)\}/g, (_all, i) => m[Number(i)] ?? '');
  }
  return en;
}
const wbLabel = (label) => WB_KO ? WB_LABELS.get(label) ?? label : wbZh(label);
if (WB_KO || WB_ZH) {
  document.documentElement.lang = WB_ZH ? 'zh-CN' : 'ko';
  document.title = wbLabel(document.title);
  for (const el of document.body.querySelectorAll('[title], [aria-label]')) {
    for (const attr of ['title', 'aria-label']) {
      if (el.hasAttribute(attr)) el.setAttribute(attr, wbLabel(el.getAttribute(attr)));
    }
  }
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const text = walker.currentNode;
    const label = text.data.trim();
    if (WB_ZH ? WB_ZH_TEXT.has(label) : WB_LABELS.has(label)) text.data = text.data.replace(label, wbLabel(label));
  }
}

const wb = window.workbench;
const $ = (s, root = document) => root.querySelector(s);
const IS_MAC = wb.platform === 'darwin';
// The ⌘ the page's own text shows (the editor's "⌘ S save"): Ctrl off the Mac.
for (const k of document.querySelectorAll('.mod-key')) k.textContent = IS_MAC ? '⌘' : 'Ctrl';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// (Off the Mac either slash: on Windows a path on disk is C:\…\name. On the Mac a backslash can be part of a name.)
const SEP = IS_MAC ? /\// : /[\\/]/;
const basename = (p) => String(p).split(SEP).pop() || String(p);
const dirname = (p) => { const i = Math.max(String(p).lastIndexOf('/'), IS_MAC ? -1 : String(p).lastIndexOf('\\')); return i < 0 ? '' : p.slice(0, i); };
const joinPath = (dir, name) => (dir ? `${dir}/${name}` : name);

// The agents' names; their marks come from agent-logos.js (the maker's own where it may be shown,
// a neutral tile otherwise: chromium/tools/agent-logos/LICENSES.md).
const AGENT_UI = {
  claude: { label: 'Claude Code' },
  codex: { label: 'Codex' },
  gemini: { label: 'Gemini' },
  copilot: { label: 'Copilot' },
  opencode: { label: 'OpenCode' },
  cursor: { label: 'Cursor' },
  qwen: { label: 'Qwen Code' },
  amp: { label: 'Amp' },
  goose: { label: 'Goose' },
  droid: { label: 'Droid' },
  grok: { label: 'Grok Build' },
  shell: { label: 'Shell' },
  // Workbench Pro: sandboxed agents (Docker / OrbStack)
  'sandbox-claude': { label: 'Claude Code (sandbox)' },
  'sandbox-codex': { label: 'Codex (sandbox)' },
  'sandbox-shell': { label: 'Shell (sandbox)' },
};

// Claude Code, Codex and Gemini always show (with an install hint); the other agents once they're installed.
// In a fixed order (AGENT_UI's, as Meridian lists them), not the info's: its keys come back sorted
// by name, so the list would reshuffle as agents are installed.
const agentKinds = () => ['claude', 'codex', 'gemini', ...Object.keys(AGENT_UI).filter((id) => S.info?.agents?.[id]?.extra && S.info.agents[id].installed)];

// Workbench Pro: events for workbench-pro.js and plugins ('project', 'file-open', 'file-save', 'info').
const bus = new EventTarget();
const emit = (type, detail) => bus.dispatchEvent(new CustomEvent(type, { detail }));
const ACCESS_LABEL = WB_KO ? { off: '꺼짐', read: '읽기 전용', ask: '동작 전 묻기', full: '모든 권한' } : { off: 'Off', read: 'Read only', ask: 'Ask before acting', full: 'Full control' };
// The agent access levels in words (as in Settings › AI).
const ACCESS_DETAIL = WB_KO ? {
  off: '에이전트가 브라우저를 보거나 조작할 수 없습니다.',
  read: '에이전트가 탭 목록과 페이지를 보고 화면을 캡처할 수 있습니다.',
  ask: '에이전트가 페이지 이동, 클릭, 입력도 할 수 있습니다. 동작마다 승인을 요청합니다.',
  full: '에이전트가 승인 없이 브라우저를 조작합니다. 신뢰하는 에이전트에만 허용하세요.',
} : {
  off: 'Agents can’t see or touch the browser.',
  read: 'Agents can list tabs, read pages and take screenshots.',
  ask: 'Agents can also navigate, click and type — you confirm every action.',
  full: 'Agents act in the browser without asking. Only for agents you trust.',
};
// Claude Code's permission modes: the ones a session can be restarted in (`pick`), and the others
// its hooks may report.
const PERMISSION_MODES = {
  default: { label: (WB_KO ? '동작 전 묻기' : wbZh('Ask before acting')), detail: (WB_KO ? '명령 실행이나 파일 변경 전에 묻습니다.' : wbZh('It asks before it runs commands or changes files.')), pick: true },
  acceptEdits: { label: (WB_KO ? '파일 수정 허용' : wbZh('Accept file edits')), detail: (WB_KO ? '파일은 묻지 않고 변경하며 명령 실행 전에는 묻습니다.' : wbZh('It changes files without asking, and asks before running commands.')), pick: true },
  auto: { label: (WB_KO ? '자동' : wbZh('Auto')), detail: (WB_KO ? 'Claude Code가 안전하다고 판단한 작업만 바로 실행하고 나머지는 묻습니다.' : wbZh('Claude Code decides what is safe to run; it asks about the rest.')), pick: true },
  bypassPermissions: { label: (WB_KO ? '승인 절차 건너뛰기' : wbZh('Bypass: never ask')), detail: (WB_KO ? '묻지 않고 명령을 실행하고 파일을 변경합니다.' : wbZh('It runs commands and changes files without asking.')), pick: true, risky: true },
  plan: { label: (WB_KO ? '계획만 작성' : wbZh('Plan only')), detail: (WB_KO ? '내용을 읽고 계획을 세웁니다. 계획을 승인할 때까지 변경하지 않습니다.' : wbZh('It reads and plans, and changes nothing until you approve the plan.')) },
  dontAsk: { label: (WB_KO ? '묻지 않기' : wbZh('Don’t ask')), detail: (WB_KO ? '미리 허용한 작업만 수행하고 나머지는 건너뜁니다.' : wbZh('It does only what is allowed in advance and skips the rest.')) },
};

const S = {
  info: null,
  elsewhere: [],
  elsewhereAt: 0,
  project: null,          // { root, name, preview }
  showHidden: false,
  tree: new Map(),        // dir rel path -> { entries, open }
  selected: null,
  tabs: [],               // editor tabs: { path, model, savedVersion, mtimeMs, viewState, state: 'ok'|'deleted'|'conflict', special }
  activeTab: null,
  savedSessions: new Map(),   // root → its saved chats, as last written
  sessionsKnown: new Set(),   // roots whose saved chats were read: only those are written
  terms: [],              // { id, kind, title, xterm, fit, el, exited, browserTools }
  installs: new Map(),    // welcome screen: terminal id -> { kind, xterm, fit, el } of an install running there
  signIns: null,          // { claude: true|false|null, … } as last asked, with signInsAt
  activeTerm: null,
  monaco: null,
  editor: null,
  initReceived: false,
};

// ---------------------------------------------------------------- small UI helpers

function iconize(root = document) {
  for (const el of root.querySelectorAll('.ic-slot[data-icon]')) {
    if (!el.firstChild) el.innerHTML = icon(el.dataset.icon, Number(el.dataset.size) || 14);
  }
}

function toast(text, timeout = 2600) {
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = text;
  $('#toasts').appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 250); }, timeout);
}

function modal(html, onMount) {
  const overlay = $('#modal-overlay');
  $('#modal').className = '';
  $('#modal').innerHTML = html;
  overlay.hidden = false;
  const close = () => { overlay.hidden = true; $('#modal').innerHTML = ''; overlay.onmousedown = null; };
  overlay.onmousedown = (e) => { if (e.target === overlay) { close(); overlay.dispatchEvent(new Event('dismiss')); } };
  onMount($('#modal'), close);
}

function askText(title, value = '', hint = '') {
  return new Promise((resolve) => {
    modal(`<h3>${esc(title)}</h3>${hint ? `<p>${esc(hint)}</p>` : ''}<input id="ask" spellcheck="false" value="${esc(value)}">
      <div class="modal-actions"><button class="btn" data-a="cancel">${wbLabel('Cancel')}</button><button class="btn accent" data-a="ok">${wbLabel('OK')}</button></div>`, (m, close) => {
      const input = $('#ask', m);
      input.focus();
      // Select the name part (not the extension), like Finder.
      const dot = value.lastIndexOf('.');
      input.setSelectionRange(0, dot > 0 ? dot : value.length);
      const done = (v) => { close(); resolve(v); };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') done(input.value.trim()); if (e.key === 'Escape') done(null); });
      m.addEventListener('click', (e) => { const a = e.target.closest('[data-a]')?.dataset.a; if (a) done(a === 'ok' ? input.value.trim() : null); });
      $('#modal-overlay').addEventListener('dismiss', () => resolve(null), { once: true });
    });
  });
}

// Where each agent sends your prompts and the project's files. Before the first start (once per
// Workbench, or never again after "Always start"), the person decides.
const AGENT_DESTINATION = {
  claude: 'Anthropic (Claude)', codex: 'OpenAI (Codex)', gemini: 'Google (Gemini)', copilot: 'GitHub (Copilot)',
  cursor: 'Anysphere (Cursor)', qwen: 'Alibaba (Qwen)', amp: 'Sourcegraph (Amp)', droid: 'Factory (Droid)', grok: 'xAI (Grok)',
  goose: 'the AI service Goose is set up with', opencode: 'the AI service OpenCode is set up with',
};
const agentConsentGiven = new Set();
async function agentConsent(kind) {
  const base = String(kind).replace(/^sandbox-/, '');
  const to = AGENT_DESTINATION[base];
  if (!to || agentConsentGiven.has(base)) return true;
  let state = '';
  try { state = typeof wb.aiConsent === 'function' ? await wb.aiConsent(base) : 'always'; } catch {}
  if (state === 'always') return true;
  const label = AGENT_UI[kind]?.label || base;
  return new Promise((resolve) => {
    modal(`<h3>${esc(label)} sends what you type and the project's files to ${esc(to)}</h3>
      <p>Nothing has been sent yet. Choose once: Meridian remembers it (Settings › AI).</p>
      <div class="modal-actions"><button class="btn" data-a="cancel">${wbLabel('Cancel')}</button><button class="btn" data-a="always">Always start, don't ask</button><button class="btn accent" data-a="ok">${wbLabel("Start")}</button></div>`, (m, close) => {
      setTimeout(() => $('[data-a="cancel"]', m).focus(), 0);
      const done = (a) => {
        close();
        if (a === 'ok' || a === 'always') agentConsentGiven.add(base);
        if (a === 'ok' || a === 'always') wb.setAiConsent?.(base, a === 'always' ? 'always' : 'once').catch(() => {});
        resolve(a === 'ok' || a === 'always');
      };
      m.addEventListener('click', (e) => { const a = e.target.closest('[data-a]')?.dataset.a; if (a) done(a); });
      m.addEventListener('keydown', (e) => { if (e.key === 'Escape') done('cancel'); });
      $('#modal-overlay').addEventListener('dismiss', () => resolve(false), { once: true });
    });
  });
}

function confirmBox(title, detail, okLabel = 'OK', danger = false) {
  return new Promise((resolve) => {
    modal(`<h3>${esc(title)}</h3>${detail ? `<p>${esc(detail)}</p>` : ''}
      <div class="modal-actions"><button class="btn" data-a="cancel">${wbLabel('Cancel')}</button><button class="btn ${danger ? 'danger' : 'accent'}" data-a="ok">${esc(okLabel)}</button></div>`, (m, close) => {
      setTimeout(() => $('[data-a="cancel"]', m).focus(), 0);
      m.addEventListener('click', (e) => { const a = e.target.closest('[data-a]')?.dataset.a; if (a) { close(); resolve(a === 'ok'); } });
      m.addEventListener('keydown', (e) => { if (e.key === 'Escape') { close(); resolve(false); } });
      $('#modal-overlay').addEventListener('dismiss', () => resolve(false), { once: true });
    });
  });
}

function popover(anchor, html, onMount) {
  const pop = $('#popover');
  pop.className = '';
  pop.innerHTML = html;
  pop.hidden = false;
  const r = anchor.getBoundingClientRect();
  const w = 320;
  pop.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
  pop.style.top = (r.bottom + 8) + 'px';
  const close = () => { pop.hidden = true; document.removeEventListener('mousedown', outside, true); };
  const outside = (e) => { if (!pop.contains(e.target) && !anchor.contains(e.target)) close(); };
  setTimeout(() => document.addEventListener('mousedown', outside, true), 0);
  onMount?.(pop, close);
  return close;
}

function copyText(text) {
  navigator.clipboard.writeText(text).then(() => toast(wbLabel('Copied')), () => toast(wbLabel('Could not copy')));
}

function cssVar(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
const dark = () => matchMedia('(prefers-color-scheme: dark)').matches;

// ---------------------------------------------------------------- project

async function refreshInfo() {
  try { S.info = await wb.info(); } catch (err) { console.error(err); return; }
  renderLauncher();
  renderBrowserTools();
  emit('info', S.info);
  return S.info;
}

async function pickProject() {
  try {
    const p = await wb.pickProject();
    if (!p) return;
    const before = S.project?.root;
    await setProject(p);
    // «Cancel» over unsaved files: the browser goes back to the folder on screen too.
    if (before && before !== p.root && S.project.root === before) await wb.openProject(before);
  } catch (err) { toast(err.message); }
}

async function openRecent(path) {
  // Asked before the browser changes folders: «Cancel» must leave both sides on the one that's open.
  if (S.project && S.project.root !== path && !(await leaveProjectFiles())) return false;
  // Chats still coming back start in the folder the browser has open: not in the next one.
  await S.termsLoading?.done;
  try { await setProject(await wb.openProject(path)); return S.project?.root === path; } catch (err) { toast(err.message); refreshInfo().then(renderWelcome); return false; }
}

// «Recent projects»: the folders the person used lately in Claude Code, Codex and their editors (read on this
// computer by the handler; [] when switched off in Settings), merged with the Workbench's own list, newest first.
async function loadElsewhere(force = false) {
  if (!force && S.elsewhereAt && Date.now() - S.elsewhereAt < 30_000) return S.elsewhere;
  S.elsewhereAt = Date.now();
  try { S.elsewhere = (await wb.recentProjects?.()) || []; } catch { S.elsewhere = []; }
  return S.elsewhere;
}

function mergedRecents(limit) {
  const by = new Map();
  for (const r of S.info?.recents || []) by.set(r.path, { ...r, used: r.openedAt || 0, sourceLabel: S.elsewhere?.length ? 'Workbench' : '', own: true });
  for (const e of S.elsewhere || []) {
    const cur = by.get(e.path);
    if (!cur) { by.set(e.path, { ...e }); continue; }
    cur.resume = e.resume; cur.branch = cur.branch || e.branch; cur.shown = e.shown;
    if (e.used > cur.used) { cur.used = e.used; cur.sourceLabel = e.sourceLabel; }
  }
  return [...by.values()].sort((a, b) => (b.used || 0) - (a.used || 0)).slice(0, limit);
}

// Open a recent project and pick up an agent session there: Claude Code's sessions, or Codex's own `codex resume` list.
async function resumeRecent(r) {
  if (!(await openRecent(r.path))) return;
  if (r.resume === 'codex') return launch('codex', { resume: true });
  return resumeClaude();
}

// The open files closed, once the person is fine with losing what isn't saved.
async function leaveProjectFiles() {
  if (S.tabs.some(isDirty) && !(await confirmBox(wbLabel('Discard unsaved changes?'), wbLabel('Switching projects closes the open files.'), wbLabel('Discard'), true))) return false;
  for (const t of [...S.tabs]) closeTab(t, { force: true });
  return true;
}

async function setProject(p, { reattach = false } = {}) {
  const switching = S.project && S.project.root !== p.root;
  if (switching && !(await leaveProjectFiles())) return;
  S.project = p;
  S.tree.clear();
  S.selected = null;
  document.title = p.name;
  $('#project-name').textContent = p.name;
  $('#project-btn').title = p.root;
  $('#preview-url').value = p.preview || '';
  S.devServer = '';
  renderDevSite();
  $('#welcome').hidden = true;
  $('#main').hidden = false;
  wb.toHost({ type: 'project', root: p.root, name: p.name });
  // The tab's address names the project, so the tab reopens it after a restart (as a pinned hub does).
  try { const u = new URL(location.href); if (u.searchParams.get('project') !== p.root) { u.searchParams.set('project', p.root); history.replaceState(history.state, '', u.href); } } catch {}
  await loadDir('', true);
  renderTree();
  // (Also when none are open here: terminals that outlived a crash of the browser come back.)
  // One at a time: the project opened twice in a row (its tab reopening it, then a click) asked for
  // the terminals again while the session host's were still being attached, saw none, and started
  // every saved session a second time next to the running one.
  if (S.termsLoading?.root !== p.root) {
    const loading = { root: p.root };
    loading.done = (async () => {
      // Its saved chats were brought back here already. (Another repository's terminals being open says
      // nothing about this one's: they were never brought back then, and the next save forgot them.)
      if (!reattach && S.sessionsKnown.has(p.root)) return;
      // Read before the running ones attach: from then on the list is saved as what's here now.
      const saved = await wb.claudeSessions().catch(() => null);
      const all = await reattachTerminals();
      const alive = all < 0 ? all : S.terms.filter((t) => t.root === p.root).length;
      if (!alive) await restoreClaudeSessions(p.root);
      // Some still run, others ended while Meridian was away (killed, say): those come back too.
      else if (alive > 0 && saved) await restoreClaudeSessions(p.root, saved);
    })().finally(() => { if (S.termsLoading === loading) S.termsLoading = null; });
    S.termsLoading = loading;
  }
  await S.termsLoading?.done;
  // (Another switch came in the meantime: that one lays the terminals out.)
  if (S.project !== p) return;
  if (typeof reposSwitched === 'function') reposSwitched(p.root);
  layoutTerminals();
  emit('project', p);
}

async function projectMenu(anchor = null) {
  await Promise.all([refreshInfo(), loadElsewhere()]);
  // (Not the folders Studio once made for its own tasks: they aren't the person's repositories.)
  const recents = mergedRecents(60).filter((r) => r.path !== S.project?.root && !reposStudios(r.path)).slice(0, 8);
  const close = popover(anchor?.isConnected ? anchor : anchor ? $('#repo-add') || $('#project-btn') : $('#project-btn'), `
    <h3>${esc(S.project?.name || 'Projects')}</h3>
    ${S.project ? `<p>${esc(S.project.root)}</p>` : ''}
    <div id="pop-recents"></div>
    <div class="row"><button class="btn small" data-a="reveal" ${S.project ? '' : 'disabled'}>${IS_MAC ? (WB_KO ? 'Finder에서 보기' : wbZh('Show in Finder')) : wbLabel('Show in folder')}</button><button class="btn small accent" data-a="open">${WB_KO ? '폴더 열기…' : wbZh('Open folder…')}</button></div>`, (pop, closeIt) => {
    const list = $('#pop-recents', pop);
    for (const r of recents) list.appendChild(recentRow(r, () => { closeIt(); openRecent(r.path); }, false, () => { closeIt(); resumeRecent(r); }));
    pop.addEventListener('click', (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (a === 'open') { closeIt(); pickProject(); }
      if (a === 'reveal') { closeIt(); wb.reveal(''); }
    });
  });
  return close;
}

function recentRow(r, onOpen, forgettable = true, onResume = null) {
  const b = document.createElement('button');
  b.className = 'recent';
  b.dataset.path = r.path;
  const canResume = r.resume === 'claude' || r.resume === 'codex';
  b.innerHTML = `<span class="ic-slot" data-icon="folder"></span><span class="name"></span>${r.branch ? '<span class="branch"><span class="ic-slot" data-icon="branch" data-size="11"></span><span class="branch-name"></span></span>' : ''}<span class="path"></span><span class="meta"></span><span class="acts">${canResume ? `<span class="btn small resume" role="button">${wbLabel("Resume")}</span>` : ''}${forgettable ? `<span class="icon-btn small forget" title="${wbLabel("Remove from list")}"><span class="ic-slot" data-icon="x" data-size="12"></span></span>` : ''}</span>`;
  $('.name', b).textContent = r.name;
  // (Marks keep "~/…" reading left to right in the right-to-left box that cuts long paths at their start.)
  $('.path', b).textContent = `\u200e${r.shown || r.path}\u200e`;
  b.title = r.path;
  if (r.branch) $('.branch-name', b).textContent = r.branch;
  $('.meta', b).textContent = [r.sourceLabel, r.used ? sessionWhen(r.used) : ''].filter(Boolean).join(' · ');
  const resume = $('.resume', b);
  if (resume) resume.title = r.resume === 'codex' ? 'Open it and pick up a Codex session' : 'Open it and pick up a Claude Code session';
  iconize(b);
  b.addEventListener('click', async (e) => {
    if (e.target.closest('.forget')) {
      e.stopPropagation();
      await wb.forgetRecent(r.path);
      await Promise.all([refreshInfo(), loadElsewhere(true)]); renderWelcome();
      return;
    }
    if (e.target.closest('.resume')) {
      e.stopPropagation();
      return onResume ? onResume() : resumeRecent(r);
    }
    onOpen();
  });
  return b;
}

function renderRecents() {
  const recents = $('#recents');
  recents.innerHTML = '';
  const list = mergedRecents(8);
  if (list.length) {
    recents.innerHTML = `<h2>${wbLabel("Recent")}</h2>`;
    for (const r of list) recents.appendChild(recentRow(r, () => openRecent(r.path)));
  }
}

function renderWelcome() {
  const info = S.info || {};
  $('#welcome').hidden = !!S.project;
  $('#main').hidden = !S.project;
  renderRecents();
  if (!S.project) loadElsewhere().then(() => { if (!S.project) renderRecents(); });
  const agents = $('#welcome-agents');
  agents.innerHTML = `<h2>${wbLabel('Agents on this computer')}</h2><div class="agent-list"></div>`;
  const list = agents.querySelector('.agent-list');
  for (const id of agentKinds()) {
    const a = info.agents?.[id];
    const row = document.createElement('div');
    row.className = 'agent-row';
    row.dataset.kind = id;
    row.innerHTML = `<span class="mark-wrap"></span><span class="label"></span><span class="state"></span>`;
    row.querySelector('.mark-wrap').appendChild(agentMark(id));
    row.querySelector('.label').textContent = AGENT_UI[id].label;
    const st = row.querySelector('.state');
    // Only what was really found: until the handler has looked, it says so. Missing: one button that
    // installs it (or, when its installer can't run here, opens its maker's install page).
    const running = [...S.installs.values()].some((x) => x.agent === id && !x.exited);
    if (!info.agents) st.textContent = wbLabel('Checking…');
    else if (a?.installed) { st.textContent = wbLabel('Installed'); st.classList.add('ok'); }
    else if (running) st.textContent = wbLabel('Installing…');
    else row.appendChild(installButton(id, 'btn small install-btn'));
    list.appendChild(row);
  }
  const err = $('#terminal-error');
  err.hidden = info.terminals !== false;
  err.textContent = info.terminals === false ? `Terminals are unavailable: ${info.terminalError || 'node-pty failed to load'}` : '';
}

// An agent's mark (agent-logos.js): its maker's where that may be shown, else a neutral tile.
// "install:gemini" (an install terminal) shows Gemini's.
function agentMark(kind, cls = 'mark') {
  const m = document.createElement('span');
  m.className = cls + ' brand';
  const id = String(kind).replace(/^install:/, '');
  m.dataset.kind = id;
  m.innerHTML = typeof agentLogoSvg === 'function' ? agentLogoSvg(id, 24) : '';
  return m;
}

// ---------------------------------------------------------------- launcher + browser-tools status

// The top bar's one agent control: the agent it starts (the last one picked) with its mark and name.
// A click opens the menu of agents: each with its state (ready, sign in, install), and whether the
// agents may use this browser, in words.
const PICK_KEY = 'meridian.workbench.agent';
function pickedAgent() {
  const kinds = [...agentKinds(), 'shell'];
  const ok = (k) => k === 'shell' || !!S.info?.agents?.[k]?.installed;
  let saved = null;
  try { saved = localStorage.getItem(PICK_KEY); } catch {}
  if (saved && kinds.includes(saved) && ok(saved)) return saved;
  return kinds.find((k) => k !== 'shell' && ok(k)) || 'claude';
}
function rememberAgent(kind) { try { localStorage.setItem(PICK_KEY, kind); } catch {} }

function renderLauncher() {
  const bar = $('#launcher');
  if (!bar) return;
  const kind = pickedAgent();
  const installed = kind === 'shell' || !!S.info?.agents?.[kind]?.installed;
  // The same button stays while it says the same: one built anew under a press loses the click.
  const says = `${kind}|${installed}|${AGENT_UI[kind].label}`;
  if ($('#agent-pick')?.dataset.says === says) {
    if (S.agentMenu && !$('#popover').hidden) S.agentMenu.redraw();
    return;
  }
  const b = document.createElement('button');
  b.dataset.says = says;
  b.id = 'agent-pick';
  b.className = 'launch agent-pick' + (installed ? '' : ' missing');
  b.setAttribute('aria-haspopup', 'menu');
  b.dataset.kind = kind;
  const label = document.createElement('span');
  label.className = 'pick-label';
  label.textContent = AGENT_UI[kind].label;
  const caret = document.createElement('span');
  caret.className = 'ic-slot caret';
  caret.dataset.icon = 'chevronDown';
  caret.dataset.size = '12';
  b.append(agentMark(kind), label, caret);
  b.title = wbLabel('Start an agent in this project');
  b.addEventListener('click', () => agentMenu(b));
  bar.replaceChildren(b);
  iconize(bar);
  // An open menu shows the news (a sign-in found, an install done).
  if (S.agentMenu && !$('#popover').hidden) S.agentMenu.redraw();
}

// Whether the installed agents are signed in, asked again after a minute (each asks its own CLI).
async function refreshSignIns(force = false) {
  if (typeof wb.agentSignIns !== 'function') return S.signIns;
  if (!force && S.signIns && Date.now() - S.signInsAt < 60_000) return S.signIns;
  try { S.signIns = await wb.agentSignIns(); S.signInsAt = Date.now(); } catch {}
  return S.signIns;
}

function agentState(kind) {
  if (kind === 'shell') return { ready: true, text: '' };
  const a = S.info?.agents?.[kind];
  if (!S.info?.agents) return { text: wbLabel('Checking…') };
  if (!a?.installed) return [...S.installs.values(), ...S.terms].some((x) => x.kind === `install:${kind}` && !x.exited)
    ? { text: wbLabel('Installing…') } : { install: true, text: a?.needs ? `Needs ${a.needs.replace(/ \(.*\)$/, '')}` : wbLabel('Not installed') };
  const signed = S.signIns?.[kind];
  if (signed === false) return { signIn: true, text: 'Not signed in' };
  return { ready: true, text: signed === true ? wbLabel('Ready') : '' };
}

// `from` 'chats': opened by Chats «+», with the «Own copy of the project» switch (chat-copy.js).
function agentMenu(anchor, from = '') {
  if (S.agentMenu && !$('#popover').hidden) { S.agentMenu.close(); return; }
  const close = popover(anchor, '<div class="agent-menu" role="menu" aria-label="Agents"><div class="am-list"></div><div class="am-plugins"></div><div class="am-access"></div></div>', (pop, done) => {
    pop.classList.add('agent-pop');
    pop.dataset.from = from;
    // A redraw while a row is pressed waits for the click: rows built anew under the pointer would
    // take the release, and the click would reach neither.
    let pressed = false, waiting = false;
    const menu = $('.agent-menu', pop);
    menu.addEventListener('pointerdown', () => { pressed = true; }, true);
    menu.addEventListener('pointerup', () => {
      pressed = false;
      if (waiting) { waiting = false; setTimeout(() => { if (!pop.hidden) drawAgentMenu(pop, done); }); }
    }, true);
    const redraw = () => { if (pressed) waiting = true; else drawAgentMenu(pop, done); };
    S.agentMenu = { close: done, redraw };
    redraw();
    refreshSignIns().then(() => { if (!pop.hidden) redraw(); });
  });
  return close;
}

function drawAgentMenu(pop, close) {
  const list = $('.am-list', pop);
  const picked = pickedAgent();
  // Redrawn when the sign-ins come back: when nothing its rows show changed, they stay as they are, so
  // a click that is under way (pressed on a row, not yet released) still reaches that row. The rest
  // of the menu (the copy switch, plugins, access) is drawn every time.
  const kinds = [...agentKinds(), 'shell'];
  const shown = JSON.stringify([picked, S.info?.agentAccess || 'off', typeof proLauncherExtras === 'function',
    kinds.map((k) => [k, agentState(k), !!S.info?.agents?.[k]?.mcp])]);
  const same = list.dataset.shown === shown;
  list.dataset.shown = shown;
  if (!same) list.replaceChildren();
  for (const kind of same ? [] : kinds) {
    const a = S.info?.agents?.[kind];
    const st = agentState(kind);
    const row = document.createElement('div');
    row.className = 'am-row' + (st.ready ? '' : ' off') + (kind === picked ? ' picked' : '');
    row.dataset.kind = kind;
    const main = document.createElement('button');
    main.className = 'am-main';
    main.setAttribute('role', 'menuitem');
    const text = document.createElement('span');
    text.className = 'am-text';
    const name = document.createElement('span');
    name.className = 'am-name';
    name.textContent = AGENT_UI[kind].label;
    const sub = document.createElement('span');
    sub.className = 'am-sub' + (st.ready && st.text ? ' ok' : '');
    // Which of them can use this browser (when that's on), in words: no icon to decode.
    const browser = st.ready && a?.mcp && (S.info?.agentAccess || 'off') !== 'off';
    sub.textContent = [st.text, browser ? 'uses this browser' : ''].filter(Boolean).join(' · ');
    text.append(name, sub);
    main.append(agentMark(kind), text);
    if (st.ready) {
      main.title = kind === 'shell' ? 'Open a shell in the project' : `Start ${AGENT_UI[kind].label} in the project`;
      main.addEventListener('click', () => {
        const copy = typeof copyWanted === 'function' && copyWanted(pop);
        close(); rememberAgent(kind); renderLauncher(); launch(kind, copy ? { copy: true } : {});
      });
    } else {
      main.disabled = !st.signIn;
      if (st.signIn) main.addEventListener('click', () => { close(); rememberAgent(kind); renderLauncher(); signInAgent(kind); });
    }
    row.appendChild(main);
    if (st.install) row.appendChild(installButton(kind, 'btn small am-act', () => close()));
    if (st.signIn) {
      const b = document.createElement('button');
      b.className = 'btn small am-act';
      b.textContent = wbLabel('Sign in');
      b.title = `${AGENT_UI[kind].label} opens in a terminal here and asks you to sign in`;
      b.addEventListener('click', () => { close(); rememberAgent(kind); renderLauncher(); signInAgent(kind); });
      row.appendChild(b);
    }
    if (kind === 'claude' && st.ready) {
      const b = document.createElement('button');
      b.className = 'icon-btn am-resume';
      b.title = wbLabel('Resume a recent Claude Code session');
      b.setAttribute('aria-label', b.title);
      b.innerHTML = '<span class="ic-slot" data-icon="history" data-size="14"></span>';
      b.addEventListener('click', () => { close(); resumeClaude(); });
      row.appendChild(b);
    }
    list.appendChild(row);
  }
  if (typeof copyMenuSwitch === 'function') copyMenuSwitch(pop);
  // Workbench Pro: plugin launchers, in the same menu.
  const plugins = $('.am-plugins', pop);
  plugins.replaceChildren();
  if (typeof proLauncherExtras === 'function') proLauncherExtras(plugins);
  for (const b of plugins.querySelectorAll('button')) b.addEventListener('click', () => close());
  plugins.hidden = !plugins.children.length;
  drawAccess($('.am-access', pop));
  iconize(pop);
}

// The agents' access to this browser as a switch in words (it was a globe next to the agent).
function drawAccess(box) {
  const access = S.info?.agentAccess || 'off';
  const on = access !== 'off';
  box.innerHTML = `<label class="am-switch"><span class="am-text"><span class="am-name">${wbLabel("Agents can use this browser")}</span>
    <span class="am-sub"></span></span><span class="switch"><input type="checkbox" id="agent-access"${on ? ' checked' : ''}><span></span></span></label>`;
  $('.am-sub', box).textContent = WB_KO ? ACCESS_DETAIL[access] : on ? `${ACCESS_LABEL[access]}: ${ACCESS_DETAIL[access].replace(/^Agents /, 'they ')}` : wbZh('Off: agents started here can’t see or touch your tabs.');
  const more = document.createElement('button');
  more.className = 'link am-settings';
  more.textContent = wbLabel('More in Settings › AI');
  more.addEventListener('click', () => wb.toHost({ type: 'settings-ai' }));
  box.appendChild(more);
  $('#agent-access', box).addEventListener('change', async (e) => {
    wb.toHost({ type: 'agent-access', on: e.target.checked });
    // The pref is the truth: read it back.
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 80));
      const info = await wb.info().catch(() => null);
      if (info && (info.agentAccess !== 'off') === e.target.checked) { S.info = info; break; }
    }
    renderBrowserTools();
    drawAccess(box);
    if (S.agentMenu) S.agentMenu.redraw();
  });
}

// Sign in: the agent itself in a terminal; it asks for the sign-in on its first screen.
async function signInAgent(kind) {
  const t = await launch(kind);
  if (t) toast(`Sign in to ${AGENT_UI[kind].label} in its terminal`, 4000);
  S.signIns = null;
}

// The Install button (the welcome screen's list, the agent menu): the agent's own install command in a
// terminal you watch, then it looks again. No npm here: its maker's install page instead.
function installButton(kind, className, before) {
  const a = S.info?.agents?.[kind] || {};
  const b = document.createElement('button');
  b.className = className;
  b.dataset.install = kind;
  b.textContent = a.needs ? wbLabel('Install…') : wbLabel('Install');
  b.title = WB_KO ? (a.needs ?
    `${AGENT_UI[kind].label} 설치에 필요한 ${a.needs}이(가) 없어 설치 페이지를 엽니다` :
    `터미널에서 ${a.install || '설치 프로그램'} 실행`) : a.needs ? wbZh(`${AGENT_UI[kind].label}’s installer needs ${a.needs}, which isn’t on this computer: opens its install page`)
    : wbZh(`Runs ${a.install || 'its installer'} in a terminal here`);
  b.addEventListener('click', (e) => { e.stopPropagation(); before?.(); installAgent(kind); });
  return b;
}

async function installAgent(kind) {
  const a = S.info?.agents?.[kind] || {};
  const label = AGENT_UI[kind]?.label || kind;
  if (a.needs || !a.install) {
    if (a.page) wb.toHost({ type: 'link', url: a.page });
    toast(a.needs ? `${label} needs ${a.needs} first: its install page is open` : `${label}’s install page is open`, 5000);
    return null;
  }
  if (S.info?.terminals === false) { toast(`Terminals are unavailable: ${S.info.terminalError || ''}`, 5000); return null; }
  // A project open: a Workbench terminal tab. The welcome screen: a terminal under its list.
  if (S.project) {
    $('#term-area').classList.remove('collapsed');
    let info;
    try {
      const dims = estimateDims($('#term-host'));
      info = await wb.ptyCreate({ kind: `install:${kind}`, cols: dims.cols, rows: dims.rows });
      info.size = `${dims.cols}x${dims.rows}`;
    } catch (err) { toast(String(err.message || err), 5000); return null; }
    const t = mountTerm(info);
    activateTerm(t);
    renderLauncher();
    return t;
  }
  const box = $('#welcome-install');
  box.hidden = false;
  box.replaceChildren();
  const head = document.createElement('div');
  head.className = 'install-head';
  const title = document.createElement('span');
  title.className = 'install-title';
  title.textContent = WB_KO ? `${label} 설치 중…` : wbZh(`Installing ${label}…`);
  const state = document.createElement('span');
  state.className = 'install-state';
  head.append(agentMark(kind), title, state);
  const el = document.createElement('div');
  el.className = 'install-term';
  box.append(head, el);
  const { xterm, fit } = newXterm();
  xterm.open(el);
  try { fit.fit(); } catch {}
  let info;
  try {
    info = await wb.ptyCreate({ kind: `install:${kind}`, cols: xterm.cols || 80, rows: xterm.rows || 12 });
  } catch (err) {
    title.textContent = `${label} couldn’t be installed`;
    state.textContent = String(err.message || err);
    return null;
  }
  const run = { id: info.id, kind: `install:${kind}`, agent: kind, xterm, fit, el, titleEl: title, stateEl: state, exited: null };
  xterm.onData((data) => { if (!run.exited) wb.ptyWrite(run.id, data); });
  S.installs.set(info.id, run);
  renderWelcome();
  return run;
}

// An install terminal ended: look again, say how it went.
async function installEnded(run, code) {
  run.exited = { code };
  const label = AGENT_UI[run.agent]?.label || run.agent;
  const info = await refreshInfo();
  const ok = !!info?.agents?.[run.agent]?.installed;
  if (run.titleEl) {
    run.titleEl.textContent = ok ? `${label} is installed` : `${label} isn’t installed yet`;
    run.stateEl.textContent = ok ? '' : code ? `the installer stopped with code ${code}` : 'it isn’t on the PATH yet';
    run.stateEl.className = 'install-state' + (ok ? ' ok' : ' bad');
  }
  toast(ok ? `${label} is installed` : `${label} isn’t installed: see the terminal`, 4000);
  if (!S.project) renderWelcome();
  else renderTermStart?.();
}

function renderBrowserTools() {
  const el = $('#browser-tools');
  const access = S.info?.agentAccess || 'off';
  el.className = `status-chip ${access}`;
  if (WB_KO) {
    $('.label', el).textContent = access === 'off' ? '에이전트용 브라우저 도구 꺼짐' : `브라우저 도구 · ${ACCESS_LABEL[access] || access}`;
    el.title = '여기서 시작한 Claude Code와 Codex는 해당 세션에서만 Meridian 브라우저 도구(MCP)를 사용할 수 있습니다.\n' +
      'Meridian 설정의 AI 항목에서 지정한 에이전트 권한이 적용됩니다.' +
      (access === 'off' ? ' 현재는 꺼져 있어 에이전트가 브라우저를 볼 수 없습니다.' : '');
    return;
  }
  $('.label', el).textContent = access === 'off' ? 'Browser tools off for agents' : `Browser tools: ${ACCESS_LABEL[access] || access}`;
  el.title = 'Claude Code and Codex started from this workbench get Meridian’s browser tools (MCP) for that session only.\n' +
    'They follow the agent access level in Meridian → Settings → AI' + (access === 'off' ? ' — currently off, so they can’t see the browser.' : '.');
}

// ---------------------------------------------------------------- file tree

async function loadDir(rel, open = S.tree.get(rel)?.open ?? false) {
  try {
    const res = await wb.list(rel, { showHidden: S.showHidden });
    S.tree.set(rel, { entries: res.entries, truncated: res.truncated, open });
  } catch (err) {
    S.tree.set(rel, { entries: [], error: err.message, open });
  }
}

function renderTree() {
  const host = $('#tree');
  const frag = document.createDocumentFragment();
  const walk = (rel, depth) => {
    const dir = S.tree.get(rel);
    if (!dir) return;
    if (dir.error) frag.appendChild(note(dir.error, depth));
    for (const e of dir.entries) {
      const row = document.createElement('div');
      const isDir = e.type === 'dir' && !e.outside;
      const sub = S.tree.get(e.path);
      const open = isDir && sub?.open;
      row.className = `node ${isDir ? 'dir' : 'file'}${open ? ' open' : ''}${e.hidden ? ' hidden-entry' : ''}${e.outside ? ' outside' : ''}${S.selected === e.path ? ' selected' : ''}`;
      row.style.setProperty('--depth', depth);
      row.dataset.path = e.path;
      row.dataset.type = isDir ? 'dir' : e.outside ? 'outside' : e.type;
      row.setAttribute('role', 'treeitem');
      row.innerHTML = `<span class="twisty">${isDir ? icon('forward', 12) : ''}</span><span class="kind">${icon(isDir ? 'folder' : 'file', 14)}</span><span class="label"></span>`;
      $('.label', row).textContent = e.name;
      if (e.outside) row.title = wbLabel('Symlink to a location outside the project — not opened');
      else if (e.link) row.title = wbLabel('Symlink');
      const tab = S.tabs.find((t) => t.path === e.path);
      if (tab && isDirty(tab)) row.insertAdjacentHTML('beforeend', '<span class="dirty-dot"></span>');
      if (!isDir && typeof chatTreeMark === 'function') chatTreeMark(row, e.path);
      frag.appendChild(row);
      if (open) {
        walk(e.path, depth + 1);
        if (!S.tree.get(e.path).entries.length && !S.tree.get(e.path).error) frag.appendChild(note('Empty folder', depth + 1));
      }
    }
    if (dir.truncated) frag.appendChild(note('Too many entries — only the first 5000 are shown', depth));
  };
  walk('', 0);
  host.replaceChildren(frag);
}

function note(text, depth) {
  const n = document.createElement('div');
  n.className = 'tree-note';
  n.style.setProperty('--depth', depth);
  n.textContent = text;
  return n;
}

async function toggleDir(rel) {
  const d = S.tree.get(rel);
  if (d?.open) { d.open = false; renderTree(); return; }
  await loadDir(rel, true);
  renderTree();
}

function selectNode(rel) {
  S.selected = rel;
  for (const n of document.querySelectorAll('.node.selected')) n.classList.remove('selected');
  const row = [...document.querySelectorAll('.node')].find((n) => n.dataset.path === rel);
  row?.classList.add('selected');
  row?.scrollIntoView({ block: 'nearest' });
}

function initTree() {
  const tree = $('#tree');
  tree.addEventListener('click', (e) => {
    const row = e.target.closest('.node');
    if (!row) return;
    selectNode(row.dataset.path);
    if (row.dataset.type === 'dir') toggleDir(row.dataset.path);
    else if (row.dataset.type === 'file') openFile(row.dataset.path, { preview: true });
  });
  tree.addEventListener('dblclick', (e) => {
    const row = e.target.closest('.node');
    if (row?.dataset.type === 'file') openFile(row.dataset.path, { focus: true });
  });
  tree.addEventListener('keydown', (e) => {
    const rows = [...tree.querySelectorAll('.node')];
    const i = rows.findIndex((r) => r.dataset.path === S.selected);
    const cur = rows[i];
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = rows[Math.max(0, Math.min(rows.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))];
      if (next) selectNode(next.dataset.path);
    } else if (e.key === 'ArrowRight' && cur?.dataset.type === 'dir' && !S.tree.get(cur.dataset.path)?.open) toggleDir(cur.dataset.path);
    else if (e.key === 'ArrowLeft' && cur) {
      if (cur.dataset.type === 'dir' && S.tree.get(cur.dataset.path)?.open) toggleDir(cur.dataset.path);
      else if (dirname(cur.dataset.path)) selectNode(dirname(cur.dataset.path));
    } else if (e.key === 'Enter' && cur) {
      if (cur.dataset.type === 'dir') toggleDir(cur.dataset.path); else if (cur.dataset.type === 'file') openFile(cur.dataset.path, { focus: true });
    } else if ((e.key === 'Backspace' && (IS_MAC ? e.metaKey : true)) || e.key === 'Delete') {
      if (cur) deleteEntry(cur.dataset.path, cur.dataset.type === 'dir');
    }
  });
  tree.addEventListener('contextmenu', async (e) => {
    e.preventDefault();
    const row = e.target.closest('.node');
    const rel = row?.dataset.path || '';
    const isDir = !row || row.dataset.type === 'dir';
    if (row) selectNode(rel);
    const base = isDir ? rel : dirname(rel);
    const items = [
      { id: 'new-file', label: wbLabel('New File…') },
      { id: 'new-dir', label: wbLabel('New Folder…') },
      { type: 'separator' },
      ...(row ? [{ id: 'rename', label: wbLabel('Rename…') }, { id: 'delete', label: wbLabel('Move to Trash') }, { type: 'separator' }] : []),
      { id: 'copy-path', label: wbLabel('Copy Path') },
      { id: 'copy-rel', label: 'Copy Relative Path', enabled: !!row },
      { id: 'reveal', label: IS_MAC ? 'Reveal in Finder' : 'Show in Folder' },
    ];
    const choice = await wb.menu(items);
    if (choice === 'new-file') createEntry(base, 'file');
    if (choice === 'new-dir') createEntry(base, 'dir');
    if (choice === 'rename') renameEntry(rel);
    if (choice === 'delete') deleteEntry(rel, isDir);
    if (choice === 'copy-path') copyText(S.project.root + (rel ? '/' + rel : ''));
    if (choice === 'copy-rel') copyText(rel);
    if (choice === 'reveal') wb.reveal(rel);
  });
  $('#tree-new-file').addEventListener('click', () => {
    const sel = S.selected && [...document.querySelectorAll('.node')].find((n) => n.dataset.path === S.selected);
    createEntry(sel ? (sel.dataset.type === 'dir' ? S.selected : dirname(S.selected)) : '', 'file');
  });
  $('#tree-hidden').addEventListener('click', async () => {
    S.showHidden = !S.showHidden;
    $('#tree-hidden').classList.toggle('on', S.showHidden);
    $('#tree-hidden').title = S.showHidden ? 'Hide .git and node_modules' : 'Show hidden folders (.git, node_modules)';
    await refreshTree();
  });
  $('#tree-refresh').addEventListener('click', () => refreshTree());
}

async function refreshTree(dirs = null) {
  const targets = dirs || [...S.tree.keys()];
  await Promise.all(targets.filter((d) => S.tree.has(d) && (d === '' || S.tree.get(d).open)).map((d) => loadDir(d)));
  renderTree();
}

function validName(name) {
  return name && !name.includes('/') && !name.includes('\\') && name !== '.' && name !== '..' && !name.includes('\0');
}

async function createEntry(dir, kind) {
  const name = await askText(kind === 'dir' ? wbLabel('New folder') : wbLabel('New file'), '', dir ? (WB_KO ? `${dir}/ 안에 만들기` : wbZh(`In ${dir}/`)) : wbLabel('In the project root'));
  if (!name) return;
  // Allow "src/utils/new.js" style paths for files: create intermediate folders one by one.
  const parts = name.split('/').filter(Boolean);
  if (!parts.length || !parts.every(validName)) return toast(wbLabel('Invalid name'));
  try {
    let cur = dir;
    for (let i = 0; i < parts.length - 1; i++) {
      cur = joinPath(cur, parts[i]);
      const st = await wb.stat(cur);
      if (!st.exists) await wb.create(cur, 'dir');
      await loadDir(dirname(cur), true);
      S.tree.set(cur, { ...(S.tree.get(cur) || { entries: [] }), open: true });
    }
    const rel = joinPath(cur, parts[parts.length - 1]);
    await wb.create(rel, kind);
    if (dir) S.tree.set(dir, { ...(S.tree.get(dir) || { entries: [] }), open: true });
    await refreshTree([...new Set(['', dir, dirname(rel)])]);
    selectNode(rel);
    if (kind === 'file') openFile(rel, { focus: true });
  } catch (err) { toast(err.message); }
}

async function renameEntry(rel) {
  const name = await askText(wbLabel('Rename'), basename(rel));
  if (!name || name === basename(rel)) return;
  if (!validName(name)) return toast(wbLabel('Invalid name'));
  const to = joinPath(dirname(rel), name);
  try {
    await wb.rename(rel, to);
    for (const t of S.tabs) {
      if (t.path === rel || t.path.startsWith(rel + '/')) retargetTab(t, to + t.path.slice(rel.length));
    }
    await refreshTree([dirname(rel)]);
    selectNode(to);
  } catch (err) { toast(err.message); }
}

async function deleteEntry(rel, isDir) {
  if (!(await confirmBox(WB_KO ? `‘${basename(rel)}’ 항목을 휴지통으로 이동할까요?` : wbZh(`Move “${basename(rel)}” to the Trash?`), isDir ? wbLabel('The folder and everything in it can be restored from the Trash.') : wbLabel('You can restore it from the Trash.'), wbLabel('Move to Trash'), true))) return;
  try {
    await wb.remove(rel);
    for (const t of [...S.tabs]) if (t.path === rel || t.path.startsWith(rel + '/')) closeTab(t, { force: true });
    await refreshTree([dirname(rel)]);
  } catch (err) { toast(err.message); }
}

// ---------------------------------------------------------------- Monaco

let monacoReady = null;
function loadMonaco() {
  if (monacoReady) return monacoReady;
  monacoReady = new Promise((resolve, reject) => {
    // eslint-disable-next-line no-undef
    require.config({ paths: { vs: '/vendor/monaco/vs' } });
    // eslint-disable-next-line no-undef
    require(['vs/editor/editor.main'], () => resolve(window.monaco), reject);
  }).then((monaco) => {
    S.monaco = monaco;
    defineThemes();
    S.editor = monaco.editor.create($('#editor-host'), {
      model: null,
      automaticLayout: true,
      theme: editorThemeName(),
      fontFamily: cssVar('--mono'),
      fontSize: 13,
      lineHeight: 20,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      smoothScrolling: true,
      padding: { top: 10 },
      renderLineHighlight: 'all',
      bracketPairColorization: { enabled: true },
      guides: { bracketPairs: 'active' },
      tabSize: 2,
      fixedOverflowWidgets: true,
      scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10, useShadows: false },
    });
    S.editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, () => saveActive());
    S.editor.onDidChangeCursorPosition((e) => { $('#status-pos').textContent = `Ln ${e.position.lineNumber}, Col ${e.position.column}`; });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { defineThemes(); monaco.editor.setTheme(editorThemeName()); });
    emit('editor-ready', S.editor);
    return monaco;
  });
  monacoReady.catch((err) => { console.error('Monaco failed to load', err); toast(wbLabel('The editor failed to load')); });
  return monacoReady;
}

// Workbench Pro: settings.json may pin a theme ('light' | 'dark' | 'hc-black' | 'hc-light'); default follows the system.
function editorThemeName() {
  const t = typeof proEditorTheme === 'function' ? proEditorTheme() : 'auto';
  if (t === 'light') return 'meridian-light';
  if (t === 'dark') return 'meridian-dark';
  if (t === 'hc-black' || t === 'hc-light') return t;
  return dark() ? 'meridian-dark' : 'meridian-light';
}

function defineThemes() {
  const m = S.monaco;
  if (!m) return;
  const space = (cssVar('--space') || '#8a8fe0').replace(/^#([0-9a-f])([0-9a-f])([0-9a-f])$/i, '#$1$1$2$2$3$3');
  const hex = /^#[0-9a-f]{6}$/i.test(space) ? space : '#8a8fe0';
  m.editor.defineTheme('meridian-light', { base: 'vs', inherit: true, rules: [], colors: {
    'editor.background': '#ffffff', 'editorCursor.foreground': hex, 'editor.selectionBackground': hex + '40',
    'editor.lineHighlightBackground': '#00000006', 'editor.lineHighlightBorder': '#00000000', 'editorLineNumber.activeForeground': hex,
    'focusBorder': hex + '80', 'editorGutter.background': '#ffffff',
  } });
  m.editor.defineTheme('meridian-dark', { base: 'vs-dark', inherit: true, rules: [], colors: {
    'editor.background': '#1f1f24', 'editorCursor.foreground': hex, 'editor.selectionBackground': hex + '55',
    'editor.lineHighlightBackground': '#ffffff08', 'editor.lineHighlightBorder': '#00000000', 'editorLineNumber.activeForeground': hex,
    'focusBorder': hex + '80', 'editorGutter.background': '#1f1f24',
  } });
}

function applySpace(color) {
  if (!/^#[0-9a-f]{3,8}$/i.test(color || '')) return;
  document.documentElement.style.setProperty('--space', color);
  if (S.monaco) { defineThemes(); S.monaco.editor.setTheme(editorThemeName()); }
  for (const t of S.terms) t.xterm.options.theme = termTheme();
}

// ---------------------------------------------------------------- editor tabs

const isDirty = (t) => !!t.model && t.model.getAlternativeVersionId() !== t.savedVersion;

async function openFile(rel, { preview = false, focus = false } = {}) {
  let tab = S.tabs.find((t) => t.path === rel);
  if (tab) { activateTab(tab, focus); return tab; }
  let file;
  try { file = await wb.read(rel); } catch (err) { toast(err.message); return null; }
  tab = { path: rel, model: null, savedVersion: 0, mtimeMs: file.mtimeMs, viewState: null, state: 'ok', special: null };
  if (file.tooLarge) tab.special = `This file is too large to open here (${(file.size / 1048576).toFixed(1)} MB).`;
  else if (file.binary) tab.special = 'This looks like a binary file.';
  else {
    const monaco = await loadMonaco();
    const uri = monaco.Uri.from({ scheme: 'file', path: '/' + rel });
    monaco.editor.getModel(uri)?.dispose();
    tab.model = monaco.editor.createModel(file.content, undefined, uri);
    tab.savedVersion = tab.model.getAlternativeVersionId();
    tab.model.onDidChangeContent(() => { renderTabs(); markTreeDirty(); });
  }
  emit('file-open', rel);
  // Single-click "preview" replaces a clean, untouched preview tab, like VS Code.
  const prev = S.tabs.find((t) => t.preview && !isDirty(t));
  tab.preview = preview;
  if (preview && prev) { const i = S.tabs.indexOf(prev); disposeTab(prev); S.tabs.splice(i, 1, tab); }
  else S.tabs.push(tab);
  activateTab(tab, focus);
  return tab;
}

function activateTab(tab, focus = false) {
  if (S.activeTab && S.activeTab !== tab && S.editor && S.activeTab.model) S.activeTab.viewState = S.editor.saveViewState();
  S.activeTab = tab;
  if (tab && focus) tab.preview = false;
  const placeholder = $('#editor-placeholder');
  if (tab?.model && S.editor) {
    S.editor.setModel(tab.model);
    if (tab.viewState) S.editor.restoreViewState(tab.viewState);
    if (focus) S.editor.focus();
    placeholder.hidden = true;
  } else {
    S.editor?.setModel(null);
    placeholder.hidden = !tab?.special;
    placeholder.textContent = tab?.special || '';
  }
  $('#editor-empty').hidden = !!tab;
  $('#status-file').textContent = tab ? tab.path : '';
  if (!tab) $('#status-pos').textContent = '';
  if (tab) selectNode(tab.path);
  renderTabs();
  renderBanner();
  if (typeof chatEditorBar === 'function') chatEditorBar();
}

function renderTabs() {
  const bar = $('#editor-tabs');
  bar.replaceChildren(...S.tabs.map((t) => {
    const el = document.createElement('div');
    el.className = `etab wb-editor-tab${t === S.activeTab ? ' active' : ''}${isDirty(t) ? ' dirty' : ''}${t.state === 'deleted' ? ' deleted' : ''}`;
    el.setAttribute('role', 'tab');
    el.title = t.path + (t.state === 'deleted' ? ' (deleted on disk)' : '');
    el.innerHTML = `<span class="name"></span>${dupName(t) ? '<span class="hint"></span>' : ''}<button class="tab-close" title="${wbLabel("Close")}">${icon('x', 12)}</button>`;
    const name = $('.name', el);
    name.textContent = basename(t.path);
    if (t.preview) name.style.fontStyle = 'italic';
    if (dupName(t)) $('.hint', el).textContent = dirname(t.path);
    el.addEventListener('mousedown', (e) => { if (e.button === 1) { e.preventDefault(); closeTab(t); } });
    el.addEventListener('click', (e) => { if (e.target.closest('.tab-close')) closeTab(t); else activateTab(t, true); });
    el.addEventListener('dblclick', () => { t.preview = false; renderTabs(); });
    return el;
  }));
  bar.querySelector('.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

const dupName = (t) => S.tabs.some((o) => o !== t && basename(o.path) === basename(t.path));

let treeDirtyTimer = null;
function markTreeDirty() { clearTimeout(treeDirtyTimer); treeDirtyTimer = setTimeout(renderTree, 200); }

async function closeTab(tab, { force = false } = {}) {
  if (!force && isDirty(tab)) {
    if (!(await confirmBox((WB_KO ? `‘${basename(tab.path)}’ 파일을 저장하지 않고 닫을까요?` : wbZh(`Close “${basename(tab.path)}” without saving?`)), wbLabel('Your changes will be lost.'), wbLabel('Don’t save'), true))) return;
  }
  const i = S.tabs.indexOf(tab);
  if (i < 0) return;
  S.tabs.splice(i, 1);
  disposeTab(tab);
  if (S.activeTab === tab) activateTab(S.tabs[Math.min(i, S.tabs.length - 1)] || null);
  else renderTabs();
  renderTree();
}

function disposeTab(tab) { tab.model?.dispose(); tab.model = null; }

function retargetTab(tab, to) {
  if (!tab.model || !S.monaco) { tab.path = to; return; }
  const value = tab.model.getValue();
  const dirty = isDirty(tab);
  const wasActive = S.activeTab === tab;
  tab.model.dispose();
  tab.path = to;
  tab.model = S.monaco.editor.createModel(value, undefined, S.monaco.Uri.from({ scheme: 'file', path: '/' + to }));
  tab.savedVersion = dirty ? -1 : tab.model.getAlternativeVersionId();
  tab.model.onDidChangeContent(() => { renderTabs(); markTreeDirty(); });
  if (wasActive) activateTab(tab); else renderTabs();
}

async function saveActive() {
  const tab = S.activeTab;
  if (!tab?.model) return;
  // Someone (an agent?) changed the file since we loaded it: don't silently overwrite.
  const st = await wb.stat(tab.path).catch(() => ({ exists: false }));
  if (st.exists && st.mtimeMs !== tab.mtimeMs && tab.state !== 'ok-overwrite') {
    if (!(await confirmBox(`“${basename(tab.path)}” changed on disk`, 'It was modified outside the editor after you opened it. Overwrite it with your version?', 'Overwrite', true))) return;
  }
  try {
    const version = tab.model.getAlternativeVersionId();
    const res = await wb.write(tab.path, tab.model.getValue());
    tab.mtimeMs = res.mtimeMs;
    tab.savedVersion = version;
    tab.state = 'ok';
    tab.preview = false;
    renderTabs(); renderBanner(); renderTree();
    emit('file-save', tab.path);
  } catch (err) { toast(`Couldn’t save: ${err.message}`, 4000); }
}

// ---------------------------------------------------------------- external changes

function renderBanner() {
  const banner = $('#editor-banner');
  const t = S.activeTab;
  if (!t || (t.state !== 'conflict' && t.state !== 'deleted')) { banner.hidden = true; return; }
  banner.hidden = false;
  banner.innerHTML = t.state === 'deleted'
    ? `<span class="msg">${wbLabel("This file was deleted on disk. Save to recreate it.")}</span><button class="btn small" data-a="close">${wbLabel("Close")}</button>`
    : `<span class="msg">${wbLabel("This file changed on disk while you have unsaved edits.")}</span><button class="btn small" data-a="reload">${wbLabel("Load disk version")}</button><button class="btn small" data-a="keep">${wbLabel("Keep mine")}</button>`;
  banner.onclick = async (e) => {
    const a = e.target.closest('[data-a]')?.dataset.a;
    if (a === 'close') closeTab(t, { force: true });
    if (a === 'reload') { await reloadFromDisk(t, { force: true }); }
    if (a === 'keep') { t.state = 'ok-overwrite'; renderBanner(); }
  };
}

async function reloadFromDisk(tab, { force = false } = {}) {
  let file;
  try { file = await wb.read(tab.path); } catch { tab.state = 'deleted'; renderTabs(); renderBanner(); return; }
  if (!tab.model || file.content === undefined) { tab.mtimeMs = file.mtimeMs; return; }
  if (isDirty(tab) && !force) { tab.state = 'conflict'; tab.pendingMtime = file.mtimeMs; renderTabs(); renderBanner(); return; }
  if (tab.model.getValue() !== file.content) {
    // Replace as one undoable edit, keeping the cursor where it was.
    const sel = S.activeTab === tab ? S.editor.getSelections() : null;
    tab.model.pushEditOperations([], [{ range: tab.model.getFullModelRange(), text: file.content }], () => sel);
    tab.model.pushStackElement();
    if (sel) S.editor.setSelections(sel);
  }
  tab.savedVersion = tab.model.getAlternativeVersionId();
  tab.mtimeMs = file.mtimeMs;
  tab.state = 'ok';
  renderTabs(); renderBanner(); renderTree();
}

async function onFsChange({ paths }) {
  if (!S.project) return;
  const all = paths.includes('');
  // Folder listings: refresh every loaded folder that contains a changed path.
  const dirs = new Set();
  for (const p of paths) { dirs.add(dirname(p)); if (S.tree.has(p)) dirs.add(p); }
  await refreshTree(all ? null : [...dirs].filter((d) => S.tree.has(d)));
  // Open files: compare modification times.
  for (const tab of [...S.tabs]) {
    if (!all && !paths.some((p) => p === tab.path || tab.path.startsWith(p + '/'))) continue;
    const st = await wb.stat(tab.path).catch(() => ({ exists: false }));
    if (!st.exists) { if (tab.state !== 'deleted') { tab.state = 'deleted'; renderTabs(); renderBanner(); } continue; }
    if (tab.state === 'deleted') tab.state = 'ok';
    if (st.mtimeMs !== tab.mtimeMs && st.mtimeMs !== tab.pendingMtime) await reloadFromDisk(tab);
  }
}

// ---------------------------------------------------------------- terminals

function termTheme() {
  const d = dark();
  return {
    background: d ? '#1f1f24' : '#ffffff',
    foreground: d ? '#ececf1' : '#1d1d22',
    // (Its default is the text's colour: a white line along the scrollbar in the dark theme.)
    overviewRulerBorder: d ? '#1f1f24' : '#ffffff',
    cursor: cssVar('--space') || '#8a8fe0',
    cursorAccent: d ? '#1f1f24' : '#ffffff',
    selectionBackground: (cssVar('--space') || '#8a8fe0') + '55',
    black: d ? '#3a3a44' : '#1d1d22', brightBlack: d ? '#6b6b78' : '#6b6b78',
    red: '#e5484d', green: '#30a46c', yellow: d ? '#f5d90a' : '#ad8a00', blue: '#3e63dd', magenta: '#8e4ec6', cyan: '#0f9cb8',
    white: d ? '#d0d0d8' : '#c8c8d0', brightWhite: '#ffffff',
  };
}

// What a Mac editing key sends to the program in a terminal (null: xterm's own).
function macEditKey(e) {
  if (e.altKey === e.metaKey) return null;  // one of ⌥ or ⌘, not both
  const alt = e.altKey;
  switch (e.key) {
    case 'ArrowLeft': return alt ? '\x1bb' : '\x01';   // ESC b back a word / ^A line start
    case 'ArrowRight': return alt ? '\x1bf' : '\x05';  // ESC f forward a word / ^E line end
    case 'Backspace': return alt ? '\x1b\x7f' : '\x15'; // ESC ⌫ the word before / ^U the line before
    case 'Delete': return alt ? '\x1bd' : null;        // fn⌥⌫: ESC d the word after
    default: return null;
  }
}

function newXterm() {
  // eslint-disable-next-line no-undef
  const ts = typeof proTerminalOptions === 'function' ? proTerminalOptions() : {}; // Workbench Pro: settings.json
  const xterm = new Terminal({
    fontFamily: ts.fontFamily || cssVar('--mono'),
    fontSize: ts.fontSize || 12.5,
    lineHeight: ts.lineHeight || 1.15,
    cursorBlink: true,
    allowTransparency: false,
    scrollback: 10000,
    macOptionIsMeta: false,
    theme: termTheme(),
    allowProposedApi: true, // term.unicode (the width table below)
    // Marks of your messages over the scroll bar (chat-prompts.js).
    overviewRuler: { width: 8 },
  });
  // eslint-disable-next-line no-undef
  const fit = new FitAddon.FitAddon();
  xterm.loadAddon(fit);
  // Character widths as Claude Code and today's terminals count them (Unicode 15, whole grapheme
  // clusters): ✅ 🔧 ⚙️ 🇬🇪 👍🏽 take two columns. xterm's own table (Unicode 6) gives many of them
  // one, so the cursor ran a column behind the program and the next letter landed on the emoji.
  if (typeof UnicodeGraphemesAddon !== 'undefined') {
    // eslint-disable-next-line no-undef
    try { xterm.loadAddon(new UnicodeGraphemesAddon.UnicodeGraphemesAddon()); xterm.unicode.activeVersion = '15-graphemes'; } catch {}
  }
  return { xterm, fit };
}

// Measures the font again and redraws every terminal: a glyph width measured before the font
// arrived (or at another screen's pixel ratio) makes letters overlap until something redraws, which
// was minimizing the window and back.
function termRemeasure(t) {
  try { t.xterm._core._renderService?.handleDevicePixelRatioChange?.(); } catch {}
  try { t.xterm.clearTextureAtlas(); } catch {}
  try { t.xterm.refresh(0, t.xterm.rows - 1); } catch {}
}
let termRemeasureQueued = false;
function termRemeasureAll() {
  if (termRemeasureQueued) return;
  termRemeasureQueued = true;
  requestAnimationFrame(() => {
    termRemeasureQueued = false;
    fitActive();
    for (const t of S.terms) termRemeasure(t);
  });
}
function initTermRemeasure() {
  document.fonts?.ready?.then(termRemeasureAll);
  document.fonts?.addEventListener?.('loadingdone', termRemeasureAll);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') termRemeasureAll(); });
  window.addEventListener('focus', termRemeasureAll);
  // A move to a screen with another pixel ratio: the query is for the ratio it was made at.
  const watchRatio = () => {
    const mq = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    mq.addEventListener('change', () => { termRemeasureAll(); watchRatio(); }, { once: true });
  };
  watchRatio();
}

// Scrolling as in a Mac app: the lines follow the fingers at a steady rate. xterm hands a program
// that takes the mouse (a full-screen agent) slow trackpad moves at a third of their size and quick
// ones whole, so the scroll crawled, then jumped. `terminal.scrollSpeed` in settings.json sets the
// rate; ⌥ scrolls five times faster.
const synthetic = new WeakSet();
function scrollSpeed() {
  // eslint-disable-next-line no-undef
  const v = typeof proTerminalOptions === 'function' ? proTerminalOptions().scrollSpeed : undefined;
  return v > 0 ? v : 1;
}
function termWheel(t, e) {
  if (synthetic.has(e) || e.deltaMode !== WheelEvent.DOM_DELTA_PIXEL || !e.deltaY) return true;
  const ownMouse = t.xterm.modes.mouseTrackingMode !== 'none' || t.xterm.buffer.active.type === 'alternate';
  if (!ownMouse) {
    t.xterm.options.scrollSensitivity = scrollSpeed();
    return true;
  }
  const lineHeight = t.el.querySelector('.xterm-screen')?.getBoundingClientRect().height / t.xterm.rows || 16;
  t.wheelRest = (t.wheelRest || 0) + (e.deltaY / lineHeight) * scrollSpeed() * (e.altKey ? 5 : 1);
  const lines = Math.trunc(t.wheelRest);
  t.wheelRest -= lines;
  // The same wheel a line at a time: xterm tells the program one line for each wheel event.
  for (let i = 0; i < Math.min(Math.abs(lines), 300); i++) {
    const ev = new WheelEvent('wheel', { deltaY: Math.sign(lines), deltaMode: WheelEvent.DOM_DELTA_LINE, clientX: e.clientX, clientY: e.clientY, bubbles: true, cancelable: true });
    synthetic.add(ev);
    e.target.dispatchEvent(ev);
  }
  e.preventDefault();
  return false;
}

// Links in what programs print: web addresses open in a tab next to this one; a project file
// (src/app.ts, src/app.ts:42, ./README.md:3:7) opens in the editor at its line.
const URL_RE = /\bhttps?:\/\/[^\s<>"'`]+/g;
const FILE_RE = /(?:^|[\s('"`[])((?:\.{1,2}\/|\/)?[\w@.-]+(?:\/[\w@.-]+)*\.[A-Za-z0-9]{1,8})(?::(\d+))?(?::(\d+))?/g;
function termLinks(t) {
  return {
    provideLinks(y, done) {
      const buf = t.xterm.buffer.active;
      // The whole logical line: a long address wraps over several rows.
      let first = y - 1;
      while (first > 0 && buf.getLine(first)?.isWrapped) first--;
      let last = y - 1;
      while (buf.getLine(last + 1)?.isWrapped) last++;
      const cols = t.xterm.cols;
      let text = '';
      for (let i = first; i <= last; i++) text += (buf.getLine(i)?.translateToString(i === last) || '').padEnd(i === last ? 0 : cols);
      const at = (offset) => ({ x: (offset % cols) + 1, y: first + Math.floor(offset / cols) + 1 });
      const range = (start, length) => ({ start: at(start), end: at(start + length - 1) });
      const onRow = (r) => r.start.y <= y && r.end.y >= y;
      const links = [];
      for (const m of text.matchAll(URL_RE)) {
        // Not the sentence's full stop or closing bracket (a bracket the address opened stays).
        let url = m[0].replace(/[.,;:!?'"]+$/, '');
        while (/[)\]}>]$/.test(url) && (url.match(/[([{<]/g) || []).length < (url.match(/[)\]}>]/g) || []).length) url = url.slice(0, -1).replace(/[.,;:!?'"]+$/, '');
        const r = range(m.index, url.length);
        if (onRow(r)) links.push({ range: r, text: url, open: () => wb.toHost({ type: 'link', url }), activate: () => {} });
      }
      const files = [];
      for (const m of text.matchAll(FILE_RE)) {
        if (/^https?:/.test(text.slice(Math.max(0, m.index - 8), m.index + 1)) || m[1].includes('//')) continue;
        const start = m.index + m[0].indexOf(m[1]);
        const length = m[0].length - (start - m.index);
        const r = range(start, length);
        if (onRow(r) && !links.some((l) => l.range.start.y === r.start.y && l.range.start.x <= r.start.x && l.range.end.x >= r.end.x)) files.push({ r, path: m[1], line: +m[2] || 0, col: +m[3] || 0 });
      }
      if (!files.length || !S.project) return done(links.length ? links : undefined);
      // Only paths that are files of the project.
      const root = S.project.root.replace(/\/$/, '') + '/';
      Promise.all(files.map(async (f) => {
        let rel = f.path.startsWith(root) ? f.path.slice(root.length) : f.path.replace(/^\.\//, '');
        if (rel.startsWith('/') || rel.startsWith('../')) return null;
        const st = await wb.stat(rel).catch(() => null);
        return st?.exists && !st.dir ? { range: f.r, text: f.path, open: () => openFileAt(rel, f.line, f.col), activate: () => {} } : null;
      })).then((found) => {
        const all = links.concat(found.filter(Boolean));
        done(all.length ? all : undefined);
      });
    },
  };
}
// A click opens the link under it. Not xterm's own activation: a click that focuses the terminal
// (back from another tab) redraws it, and xterm forgets the link it was over.
function termLinkClicks(t, provider) {
  let down = null;
  t.el.addEventListener('mousedown', (e) => { down = e.button === 0 ? { x: e.clientX, y: e.clientY } : null; }, true);
  t.el.addEventListener('mouseup', (e) => {
    if (!down || e.button !== 0 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4 || t.xterm.hasSelection()) return;
    // A program that takes the mouse gets plain clicks; ⌘-click still opens.
    if (t.xterm.modes.mouseTrackingMode !== 'none' && !e.metaKey) return;
    const screen = t.el.querySelector('.xterm-screen')?.getBoundingClientRect();
    const cell = t.xterm._core._renderService?.dimensions?.css?.cell;
    if (!screen || !cell?.width) return;
    const x = Math.floor((e.clientX - screen.left) / cell.width) + 1;
    const row = Math.floor((e.clientY - screen.top) / cell.height);
    if (x < 1 || row < 0 || row >= t.xterm.rows) return;
    const y = t.xterm.buffer.active.viewportY + row + 1;
    provider.provideLinks(y, (links) => {
      const hit = (links || []).find((l) => {
        const { start: a, end: b } = l.range;
        return (y > a.y || (y === a.y && x >= a.x)) && (y < b.y || (y === b.y && x <= b.x));
      });
      hit?.open();
    });
  }, true);
}
async function openFileAt(rel, line, col) {
  const tab = await openFile(rel, { focus: true });
  if (tab?.model && S.editor && line) {
    const pos = { lineNumber: line, column: col || 1 };
    S.editor.setPosition(pos);
    S.editor.revealPositionInCenter(pos);
  }
}

// Files dropped on a terminal, or an image pasted with ⌘V: their paths are typed into it, as
// Warp and iTerm do; Claude Code attaches an image from its path. A file with no path (an image
// from a page, a screenshot copied to the clipboard) is saved first.
// A path as the shell takes it: a backslash before each special on the Mac and Linux; on Windows
// (PowerShell, cmd) in double quotes when it has a space or a special, its backslashes kept.
const shellQuote = (p) => (wb.platform !== 'win32' ? p.replace(/([^\w@%+=:,./-])/g, '\\$1') : /[^\w@%+=:,./\\-]/.test(p) ? `"${p}"` : p);
// The Mac keeps programs out of the Desktop, Documents and Downloads until the person lets them in:
// an agent handed a path there can't open it. The file was given by hand, so it gets a copy it can read.
const guardedPath = (p) => wb.platform === 'darwin' && /^\/Users\/[^/]+\/(Desktop|Documents|Downloads)\//.test(p);
async function savedCopy(f) {
  if (!f.size || f.size > 50 * 1024 * 1024) return null;
  // (A folder can't be read as a file.)
  const data = await f.arrayBuffer().catch(() => null);
  if (!data) return null;
  const bytes = new Uint8Array(data);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  const name = f.name && f.name !== 'image.png' ? f.name : `pasted-${Date.now()}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`;
  return wb.saveDrop(name, btoa(bin)).catch(() => null);
}
async function pathsOf(t, files, dropped) {
  let paths = dropped ? await wb.droppedPaths(files.map((f) => ({ name: f.name, size: f.size }))).catch(() => []) : [];
  if (paths.length !== files.length) paths = (await Promise.all(files.map(savedCopy))).filter(Boolean);
  // (Pictures only: any other file may be there to be changed, and that is the original.)
  else if (t.kind !== 'shell') paths = await Promise.all(paths.map(async (p, i) => (guardedPath(p) && files[i].type.startsWith('image/') && await savedCopy(files[i])) || p));
  if (paths.length && !t.exited) t.xterm.paste(paths.map(shellQuote).join(' ') + ' ');
  t.xterm.focus();
}
function termDrops(t) {
  const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');
  t.el.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    t.el.classList.add('drop-target');
  });
  t.el.addEventListener('dragleave', () => t.el.classList.remove('drop-target'));
  t.el.addEventListener('drop', (e) => {
    t.el.classList.remove('drop-target');
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.stopPropagation();
    pathsOf(t, [...e.dataTransfer.files], true);
  });
  // ⌘V with only an image on the clipboard (a screenshot): its saved path. Text pastes as before.
  t.el.addEventListener('paste', (e) => {
    const cd = e.clipboardData;
    if (!cd || cd.getData('text/plain')) return;
    const images = [...cd.files].filter((f) => f.type.startsWith('image/'));
    if (!images.length) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    pathsOf(t, images, false);
  }, true);
}

function mountTerm(info) {
  const el = document.createElement('div');
  el.className = 'term hidden';
  $('#term-host').appendChild(el);
  const { xterm, fit } = newXterm();
  xterm.open(el);
  const t = { id: info.id, kind: info.kind, sessionDue: 2, title: info.title, xterm, fit, el, exited: info.exited, browserTools: info.browserTools,
    secrets: info.secrets || [], guard: !!info.guard, sandbox: !!info.sandbox, then: info.then || null, root: info.root || S.project?.root || '',
    // The space's AI account it runs as (Settings › AI); '' = the agent's default.
    account: info.account || '' };
  // The size its program started at: only another one is sent.
  if (info.size) t.ptySize = info.size;
  if (typeof proGuardPaste === 'function') proGuardPaste(t); // Workbench Pro: secret paste guard
  t.custom = savedTermNames()[t.id] || '';
  // Back from a Workbench tab that was closed: what that page knew about it.
  const meta = info.meta && typeof info.meta === 'object' ? info.meta : {};
  if (!t.custom && typeof meta.name === 'string') t.custom = meta.name.slice(0, 80);
  if (typeof meta.sessionId === 'string' && /^[\w-]{1,80}$/.test(meta.sessionId)) t.sessionId = meta.sessionId;
  if (typeof meta.mode === 'string') t.permissionMode = meta.mode;
  if (typeof meta.model === 'string') t.model = meta.model;
  if (meta.remote === true) t.remote = true;
  if (meta.studio === true) t.studio = true;
  if (meta.unread === true) t.unread = true;
  if (meta.muted === true) t.muted = true;
  // A shell's OSC 7577 token, its key in the saved sessions, and "Don't bring programs back here" (chat-resume.js).
  if (typeof meta.rt === 'string' && /^[A-Za-z0-9_-]{22,64}$/.test(meta.rt)) t.resumeToken = meta.rt;
  if (typeof meta.sk === 'string' && /^[\w-]{1,80}$/.test(meta.sk)) t.shellKey = meta.sk;
  if (meta.noResume === true) t.noResume = true;
  if (meta.studio === true && typeof meta.taskDir === 'string') t.taskDir = meta.taskDir.slice(0, 255);
  // Its own copy of the project (chat-copy.js).
  if (typeof meta.copy === 'string' && /^[a-z0-9][a-z0-9-]{0,43}$/.test(meta.copy)) t.copy = { slug: meta.copy, branch: `chat/${meta.copy}`, base: '' };
  // The title the program sets (OSC 0/2): Claude Code names it after the session, with a spinner or
  // ✳ in front; a shell, after the folder or the command running.
  xterm.onTitleChange((title) => {
    let clean = String(title).replace(/^[^\p{L}\p{N}~/.]+/u, '').trim().slice(0, 80);
    // On Windows a program that sets no title has its own path as one (ConPTY): that's no name.
    if (/^([a-z]:\\|\\\\)[^\n]*\.exe$/i.test(clean)) clean = '';
    // (While it runs a command, cmd.exe says "C:\…\cmd.exe - npm run dev": the command is the name.)
    clean = clean.replace(/^(?:[a-z]:\\|\\\\)[^\n]*?\.exe\s+-\s+/i, '');
    if (clean === t.auto) return;
    t.auto = clean;
    renderTermTabs();
  });
  xterm.onData((data) => {
    if (t.exited) { if (data === '\r') restartTerm(t); return; }
    wb.ptyWrite(t.id, data);
    noteTyped(t, data);
    if (typeof promptsTyped === 'function') promptsTyped(t, data);
  });
  xterm.attachCustomKeyEventHandler((e) => {
    if (e.type === 'keydown' && (IS_MAC ? e.metaKey : e.ctrlKey && e.shiftKey) && e.key.toLowerCase() === 'k') { xterm.clear(); return false; }
    // ⇧↩ is a new line in the prompt, not Enter (Claude Code, Codex): ESC ↩, as Warp and iTerm send.
    if (e.key === 'Enter' && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      if (e.type === 'keydown' && !t.exited) wb.ptyWrite(t.id, '\x1b\r');
      return false;
    }
    // Mac text editing, as Terminal and iTerm do it: ⌥←/→ a word, ⌘←/→ the start or end of the
    // line, ⌥⌫ the word before, ⌘⌫ the whole line before. xterm sent ⌥← as ESC[1;3D, which zsh
    // doesn't know: it typed ";3D" into the line. These are the keys every shell and Claude Code know.
    const macKey = IS_MAC && !e.shiftKey && !e.ctrlKey && macEditKey(e);
    if (macKey) {
      if (e.type === 'keydown') {
        e.preventDefault();
        if (!t.exited) { wb.ptyWrite(t.id, macKey); if (macKey === '\x15') t.typed = ''; }
      }
      return false;
    }
    return true;
  });
  xterm.attachCustomWheelEventHandler((e) => termWheel(t, e));
  // Where your messages start (⌘↑ / ⌘↓): a shell's prompts too (chat-prompts.js).
  if (typeof promptsShell === 'function') promptsShell(t);
  // Programs that say how to bring them back (OSC 7577), and what runs in a shell (chat-resume.js).
  if (typeof resumeWatch === 'function') resumeWatch(t);
  const links = termExtraLinks(t, termLinks(t));
  xterm.registerLinkProvider(links);
  termLinkClicks(t, links);
  termExtras(t, links);
  termDrops(t);
  xterm.onResize(() => syncPtySize(t));
  S.terms.push(t);
  // Its size now, before anything it prints is laid out: a terminal behind the one in front (or in a
  // Workbench tab in the background) gets output too, and xterm's default 80×24 against a wider pty
  // broke Claude Code's lines and piled letters up in column 80.
  fitTerm(t);
  syncPtySize(t);
  return t;
}

// The pty gets the size xterm shows whenever they may differ: xterm's onResize only fires when its
// own size changes, and the pty of a terminal that came back (Workbench tab reopened, Meridian
// relaunched) is still at the size of the page it was shown in before.
function syncPtySize(t) {
  if (t.exited || t.closed) return;
  const { cols, rows } = t.xterm;
  const key = `${cols}x${rows}`;
  if (t.ptySize === key) return;
  t.ptySize = key;
  wb.ptyResize(t.id, cols, rows);
}

// A program that came back draws its screen again at xterm's size: a column narrower for a moment,
// then back (SIGWINCH even when the size is the same), as a terminal app does when it reattaches.
function redrawTerm(t) {
  if (t.exited || t.closed || t.xterm.cols < 3) return;
  t.ptySize = '';
  wb.ptyResize(t.id, t.xterm.cols - 1, t.xterm.rows);
  setTimeout(() => syncPtySize(t), 250);
}

// One terminal fitted to its place, if it has one now (a hidden one keeps its box: visibility, not
// display); a fit to the same size still repaints (the area was hidden). Then the pty follows.
function fitTerm(t) {
  if (t.closed || $('#term-area').classList.contains('collapsed') || !t.el.offsetWidth) return;
  const { cols, rows } = t.xterm;
  try { t.fit.fit(); } catch {}
  if (t.xterm.cols === cols && t.xterm.rows === rows) try { t.xterm.refresh(0, rows - 1); } catch {}
  syncPtySize(t);
}

async function launch(kind, { resume = false, resumeId, resumeMode, resumeModel, resumeRemote = false, name, restored = false, accountId, accountLabel, studio = false, taskDir = '', model = '', effort = '', copy = '', fork = false } = {}) {
  if (!S.project) { toast(wbLabel('Open a project first')); return null; }
  if (S.info?.terminals === false) { toast(`Terminals are unavailable: ${S.info.terminalError || ''}`, 5000); return null; }
  // Where it sends what you type, said first (not for a session reopened after a restart).
  if (!resumeId && !(await agentConsent(kind))) return null;
  // Workbench Pro: a sandbox gets only the vault secrets picked for this session.
  let secrets;
  if (String(kind).startsWith('sandbox-') && typeof proPickSandboxSecrets === 'function') {
    secrets = await proPickSandboxSecrets(kind);
    if (secrets === null) return null;
  }
  // Its own copy of the project (chat-copy.js): made now, or the one it had (a slug).
  const made = copy === true && typeof copyCreate === 'function' ? await copyCreate(kind) : null;
  if (copy === true && !made) return null;
  const copySlug = made ? made.slug : typeof copy === 'string' ? copy : '';
  $('#term-area').classList.remove('collapsed');
  let info;
  // A shell's OSC 7577 token (chat-resume.js).
  const resumeToken = kind === 'shell' && typeof resumeNewToken === 'function' ? resumeNewToken() : undefined;
  try {
    // Size the pty right from the start so TUIs (Claude Code, Codex) draw correctly.
    const host = $('#term-host');
    const dims = estimateDims(host);
    // A session resumed by id gets its name and (after a restart) "continue" on its command line:
    // nothing is typed into it before its prompt is ready.
    info = await wb.ptyCreate({ kind, cols: dims.cols, rows: dims.rows, secrets, resume, resumeId, resumeMode, resumeModel, resumeRemote, accountId, resumeToken,
      ...(resumeId && name ? { resumeName: name } : {}), ...(resumeId && restored ? { resumeContinue: true } : {}), ...(resumeId && fork ? { resumeFork: true } : {}),
      ...(studio ? { studio: true, ...(taskDir ? { taskDir } : {}) } : {}), ...(model ? { model } : {}), ...(effort ? { effort } : {}), ...(copySlug ? { copy: copySlug } : {}) });
    info.size = `${dims.cols}x${dims.rows}`;
  } catch (err) {
    if (made) wb.chatCopy('remove', { slug: made.slug }).catch(() => {});
    toast(err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''), 5000);
    if (/not installed/i.test(err.message)) refreshInfo();
    return null;
  }
  const t = mountTerm(info);
  if (resumeToken) { t.resumeToken = resumeToken; syncTermMeta(t); }
  if (made) copyStarted(t, made);
  else if (copySlug) { t.copy = { slug: copySlug, branch: `chat/${copySlug}`, base: '' }; syncTermMeta(t); }
  // Started from Studio (studio.js): its chat, with Studio's rules.
  if (studio) { t.studio = true; if (taskDir) t.taskDir = taskDir; syncTermMeta(t); }
  // Studio's rules for an agent that gets them only with its first message (agents.cc).
  // (Picked up again: its first message had them.)
  if (studio && !resumeId && typeof info.studioIntro === 'string') t.studioIntro = info.studioIntro;
  // (An agent that starts under an id given to it: Grok Build.)
  if (!resumeId && typeof info.sessionId === 'string' && info.sessionId) { t.sessionId = info.sessionId; syncTermMeta(t); saveClaudeSessions(); }
  if (resumeId) {
    // (A branch gets an id of its own, which its hooks say.)
    t.sessionId = fork ? '' : resumeId; t.permissionMode = resumeMode || ''; t.model = resumeModel || ''; t.remote = !!resumeRemote;
    // Picked up under another account than the space's, where its history is.
    if (accountId) t.accountId = accountId;
    if (accountLabel) { t.resumedWith = accountLabel; t.xterm.writeln(`\x1b[2mResumed with ${accountLabel}\x1b[0m`); toast((WB_KO ? `이 세션의 기록이 저장된 ${esc(acct)} 계정으로 재개했습니다. 스페이스 계정과 다릅니다.` : wbZh(`Resumed with ${accountLabel}`))); }
    // Started with its state already: nothing to offer to restore.
    if (!fork) t.restoredFrom = resumeId;
    // (Claude Code has it already, or got it with --name: no /rename typed.)
    if (name) saveTermName(t, name, { quiet: true });
    syncTermMeta(t);
  }
  for (const n of info.notes || []) t.xterm.writeln(`\x1b[2m${n}\x1b[0m`);
  if (t.secrets.length && !t.sandbox) t.xterm.writeln(WB_KO ? `\x1b[2m보관소의 ${t.secrets.join(", ")} 항목을 세션 환경 변수로 설정했습니다. 값은 숨깁니다.\x1b[0m` : wbZh(`\x1b[2mVault: ${t.secrets.join(', ')} ${t.secrets.length === 1 ? 'is' : 'are'} set in this session’s environment (values hidden).\x1b[0m`));
  // (A shell tab gets them too, for Claude Code started there: no notes in a plain shell.)
  if (t.guard && kind !== 'shell') t.xterm.writeln(WB_KO ? `\x1b[2mClaude Code가 .env, 키, 인증 정보를 읽기 전에 허용 여부를 묻습니다. 파일 도구는 경로를 검사하지만 셸 명령은 이름만 비교해 일부 접근을 감지하지 못할 수 있습니다.\x1b[0m` : wbZh('\x1b[2mSecret-file guard: Meridian asks before Claude Code reads .env, keys or credentials (file tools by path; shell commands only by a name match, so it is a safety net, not a wall).\x1b[0m'));
  if (info.browserTools && kind !== 'shell') t.xterm.writeln(WB_KO ? `\x1b[2m이 세션에 브라우저 도구가 연결되었습니다. 현재 권한은 ${ACCESS_LABEL[S.info?.agentAccess] || "꺼짐"}입니다. 설정 › AI에서 변경할 수 있습니다.\x1b[0m` : wbZh(`\x1b[2mMeridian browser tools are connected for this session (access: ${ACCESS_LABEL[S.info?.agentAccess] || 'off'} — change it in Settings → AI).\x1b[0m`));
  activateTerm(t);
  if (restored) continueAfterRestart(t, kind);
  return t;
}

// The size a new terminal will have, before its program starts: measured with a terminal like it, in
// its place. One started at another size is resized once it shows, and Windows' console then draws
// its screen again without what has already scrolled off it: a long first line lost its beginning.
// (No place on screen yet: about that size.)
function estimateDims(host) {
  if (host.offsetWidth) {
    const el = document.createElement('div');
    el.className = 'term hidden';
    host.appendChild(el);
    const { xterm, fit } = newXterm();
    try {
      xterm.open(el);
      const d = fit.proposeDimensions();
      if (d?.cols > 1 && d.rows > 0) return { cols: d.cols, rows: d.rows };
    } catch {} finally { xterm.dispose(); el.remove(); }
  }
  const w = Math.max(200, host.clientWidth - 24), h = Math.max(80, host.clientHeight - 12);
  return { cols: Math.max(20, Math.floor(w / 7.6)), rows: Math.max(5, Math.floor(h / 17)) };
}

async function restartTerm(t) {
  const kind = t.kind;
  await killTerm(t, { quiet: true });
  if (String(kind).startsWith('install:')) return installAgent(kind.slice(8));
  launch(kind, t.copy ? { copy: t.copy.slug } : {});
}

// The same Claude Code session again in another permission mode (bypass: no prompts), in the same
// place on the tab bar. Asked first; the old process is gone before the new one opens the session.
async function restartWithMode(t, mode) {
  if (t.kind !== 'claude' || !t.sessionId || !PERMISSION_MODES[mode]) return false;
  const ok = mode === 'bypassPermissions'
    ? await confirmBox(wbLabel('Restart with bypass permissions?'),
      'This Claude Code session continues, but it stops asking before it runs commands or changes files. Anything it is doing now is interrupted.',
      'Restart without asking', true)
    : await confirmBox(`Restart in “${PERMISSION_MODES[mode].label}”?`,
      `This Claude Code session continues: ${PERMISSION_MODES[mode].detail.replace(/^./, (c) => c.toLowerCase())} Anything it is doing now is interrupted.`,
      'Restart');
  if (!ok) return false;
  return !!(await restartSession(t, { mode }));
}

// One agent tab started again in place: its process stopped, then the same session resumed in the same
// spot on the tab bar, with these flags and the rest as it is now: Claude Code `--resume <id>` with its
// permission mode, model and Remote Control; Codex `codex resume <id>`. Same account (a session resumed
// under another account than the space's lives there), same Studio task folder, same name; the tab
// that was in front stays in front. Claude Code started by hand in a shell tab comes back as a Claude
// Code tab (as after a restart). The chat's ⋯ menu, the MCP banner and "Open on phone" (chat-actions.js)
// and restartWithMode use it. Resolves to the new tab, or null.
async function restartSession(t, { mode = t?.permissionMode || '', model = t?.model || '', remote = !!t?.remote, name = t?.custom || '' } = {}) {
  if (!t || t.closed || !t.sessionId || !RESUMABLE(t)) return null;
  // Another repository's chat starts again in its own.
  if (t.root && S.project?.root && t.root !== S.project.root && !(await reposOpen(t.root))) return null;
  if (t.restarting) return null;
  t.restarting = true;
  const kind = resumeKind(t);
  const { id, sessionId, accountId, resumedWith, studio, taskDir, copy } = t;
  const front = S.activeTerm;
  const at = S.terms.indexOf(t);
  await killTerm(t, { quiet: true });
  // The old process gone first: two of them must never write one session.
  for (let i = 0; i < 30; i++) {
    const list = await wb.ptyList().catch(() => []);
    const old = list.find((x) => x.id === id);
    if (!old || old.exited) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  const next = await launch(kind, {
    resumeId: sessionId, name, accountId: kind === 'claude' ? accountId : undefined,
    ...(kind === 'claude' ? { resumeMode: mode, resumeModel: model, resumeRemote: remote } : {}),
    ...(studio ? { studio: true, taskDir: taskDir || '' } : {}),
    ...(copy ? { copy: copy.slug } : {}),
  });
  if (!next) return null;
  if (copy) Object.assign(next.copy, { base: copy.base, site: copy.site, siteLater: copy.siteLater });
  if (resumedWith) next.resumedWith = resumedWith;
  // Muted stays muted (chat-unread.js).
  if (t.muted) { next.muted = true; syncTermMeta(next); }
  S.terms.splice(S.terms.indexOf(next), 1);
  S.terms.splice(Math.min(at, S.terms.length), 0, next);
  if (front && front !== t && !front.closed && S.terms.includes(front)) activateTerm(front);
  else renderTermTabs();
  saveClaudeSessions();
  return next;
}

// The chat shown after `t` (it was at `i`) closed: the next one of the same repository.
function termBeside(t, i) {
  const own = (x) => (x.root || '') === (t.root || '');
  return S.terms.slice(i).find(own) || S.terms.slice(0, i).reverse().find(own) || null;
}

async function killTerm(t, { quiet = false } = {}) {
  // A chat with its own copy: what about the copy (chat-copy.js)? Deleted: stopped for good.
  if (!quiet && t.copy && typeof copyCloseAsk === 'function' && S.terms.includes(t)) {
    const what = await copyCloseAsk(t);
    if (!what) return;
    if (what === 'delete') { await killTerm(t, { quiet: true }); await copyRemove(t); saveClaudeSessions(); return; }
  }
  // Closed by hand: kept a minute out of sight, ⇧⌘T brings it back (chat-reopen.js); nothing to confirm.
  if (!quiet && typeof reopenKeep === 'function' && S.terms.includes(t)) {
    const i = S.terms.indexOf(t);
    if (reopenKeep(t, i)) {
      S.terms.splice(i, 1);
      if (S.split && (S.split.a === t.id || S.split.b === t.id)) S.split = null;
      if (S.activeTerm === t) S.activeTerm = termBeside(t, i);
      if (S.activeTerm) activateTerm(S.activeTerm); else renderTermTabs();
      saveClaudeSessions();
      return;
    }
  }
  if (!quiet && !t.exited && t.kind !== 'shell') {
    if (!(await confirmBox(`Stop ${termName(t)}?`, 'The agent session in this terminal will end.', 'Stop', true))) return;
  }
  try { await wb.ptyKill(t.id); } catch {}
  t.closed = true;
  t.xterm.dispose();
  t.el.remove();
  const i = S.terms.indexOf(t);
  S.terms.splice(i, 1);
  if (S.activeTerm === t) S.activeTerm = termBeside(t, i);
  if (S.activeTerm) activateTerm(S.activeTerm); else renderTermTabs();
  if (RESUME_AGENTS.includes(t.kind)) saveClaudeSessions();
}

function activateTerm(t) {
  const before = S.activeTerm;
  S.activeTerm = t;
  if (typeof reposNote === 'function') reposNote(t);
  // Two side by side (an agent's workbench_split) while one of them is picked; another one ends it.
  if (S.split && t.id !== S.split.a && t.id !== S.split.b) S.split = null;
  const pair = splitPair();
  for (const o of S.terms) {
    o.el.classList.toggle('hidden', pair ? !pair.includes(o) : o !== t);
    o.el.classList.toggle('pane-1', !!pair && o === pair[0]);
    o.el.classList.toggle('pane-2', !!pair && o === pair[1]);
  }
  $('#term-host').dataset.split = pair ? S.split.direction : '';
  renderTermTabs();
  // Context Insights follows the agent tab picked.
  if (before !== t && typeof PRO !== 'undefined' && PRO.activePanel === 'insights' && typeof ciRedraw === 'function') ciRedraw();
  requestAnimationFrame(() => { fitActive(); t.xterm.focus(); });
}

// The terminals on screen fitted now; the ones behind them a moment later (a drag of a grip resizes
// many times), so every pty always has the size its xterm lays output out at.
function fitActive() {
  const t = S.activeTerm;
  if (!t || $('#term-area').classList.contains('collapsed')) return;
  const shown = splitPair() || [t];
  for (const o of shown) fitTerm(o);
  clearTimeout(S.fitRestTimer);
  S.fitRestTimer = setTimeout(() => { for (const o of S.terms) if (!shown.includes(o)) fitTerm(o); }, 200);
}

// The two terminals shown side by side, while both are open.
function splitPair() {
  if (!S.split) return null;
  const pair = [S.split.a, S.split.b].map((id) => S.terms.find((x) => x.id === id));
  return pair[0] && pair[1] ? pair : null;
}

function splitTerms(a, b, direction) {
  S.split = { a: a.id, b: b.id, direction: direction === 'down' ? 'down' : 'right' };
  $('#term-area').classList.remove('collapsed');
  activateTerm(b);
}

// Agents over Meridian's MCP (workbench_* tools, meridianbrowser.app/workbench-mcp): what only the page can do.
// The handler asks with {type: 'mcp', req, op}; the answer goes back with mcpReply.
async function mcpCommand(msg) {
  const answer = (result) => wb.mcpReply?.(msg.req, { result });
  const fail = (error) => wb.mcpReply?.(msg.req, { error: String(error) });
  const term = (id) => S.terms.find((x) => x.id === String(id));
  try {
    if (msg.op === 'screen') {
      const t = term(msg.id);
      if (!t) return fail('no such terminal');
      const b = t.xterm.buffer.active;
      const lines = Array.from({ length: t.xterm.rows }, (_, i) => b.getLine(b.viewportY + i)?.translateToString(true) || '');
      while (lines.length && !lines[lines.length - 1]) lines.pop();
      return answer({ text: lines.join('\n'), cols: t.xterm.cols, rows: t.xterm.rows, cursor: { x: b.cursorX, y: b.baseY + b.cursorY - b.viewportY } });
    }
    if (msg.op === 'split') {
      const a = term(msg.a), b = term(msg.b);
      if (!a || !b) return fail('no such terminal');
      splitTerms(a, b, msg.direction);
      return answer({});
    }
    if (msg.op === 'open') {
      const next = msg.split ? term(msg.split) : null;
      if (msg.split && !next) return fail('no such terminal');
      const t = await launch(String(msg.kind || 'shell'), msg.name ? { name: String(msg.name) } : {});
      if (!t) return fail(`couldn't open a ${msg.kind || 'shell'} terminal (the Workbench says why)`);
      if (msg.name) saveTermName(t, String(msg.name));
      if (next) splitTerms(next, t, msg.direction);
      return answer({ id: t.id });
    }
    fail('unknown operation');
  } catch (err) {
    fail(err?.message || err);
  }
}

// Names given by hand (double click on a tab), by terminal, for as long as the terminals live.
function savedTermNames() {
  try { return JSON.parse(sessionStorage.getItem('termNames') || '{}'); } catch { return {}; }
}

function saveTermName(t, name, { quiet = false } = {}) {
  t.custom = name;
  const all = savedTermNames();
  if (name) all[t.id] = name; else delete all[t.id];
  try { sessionStorage.setItem('termNames', JSON.stringify(all)); } catch {}
  syncTermMeta(t);
  if (RESUME_AGENTS.includes(t.kind)) saveClaudeSessions();
  if (!quiet && typeof chatsRenamed === 'function') chatsRenamed(t, name); // Claude Code's own name too (Chats list)
}

// A name given by hand, else the session's name (Claude Code's status line), else the terminal's title.
function termName(t) {
  return t.custom || (typeof termSessionName === 'function' && termSessionName(t)) || t.auto || t.title;
}

function renameTerm(t) {
  const nameEl = [...document.querySelectorAll('#term-tab-list .ttab')][S.terms.indexOf(t)]?.querySelector('.name');
  if (!nameEl) return;
  S.renamingTerm = t;
  const input = document.createElement('input');
  input.className = 'rename';
  input.value = termName(t);
  input.spellcheck = false;
  nameEl.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (keep) => {
    if (done) return;
    done = true;
    S.renamingTerm = null;
    // Empty: back to the name the program gives.
    if (keep) saveTermName(t, input.value.trim().slice(0, 80));
    renderTermTabs();
    t.xterm.focus();
  };
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') finish(true);
    else if (e.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
  input.addEventListener('click', (e) => e.stopPropagation());
}

// Drag a terminal's tab along the strip to put it elsewhere (pointer events, so a mouse and a
// trackpad both do). The order is kept: Claude Code tabs come back in it after a restart.
function dragTermTab(el, t, e) {
  if (e.button !== 0 || e.target.closest('.tab-close, .tab-usage, .tab-settings, .tab-rc, .tab-more, .rename')) return;
  const list = $('#term-tab-list');
  const startX = e.clientX;
  let dragging = false;
  const others = () => [...list.children].filter((x) => x !== el);
  const move = (ev) => {
    if (!dragging && Math.abs(ev.clientX - startX) < 5) return;
    if (!dragging) {
      dragging = true;
      S.draggingTerm = t;
      el.classList.add('dragging');
    }
    el.style.transform = `translateX(${ev.clientX - startX}px)`;
  };
  const up = (ev) => {
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', up, true);
    if (!dragging) return;
    S.draggingTerm = null;
    S.termDraggedAt = Date.now();
    // Its new place: after every other tab whose middle the pointer passed.
    const tabs = others();
    const index = tabs.filter((x) => { const r = x.getBoundingClientRect(); return r.left + r.width / 2 < ev.clientX; }).length;
    const order = S.terms.filter((x) => x !== t);
    const before = tabs[index] ? S.terms[[...list.children].indexOf(tabs[index])] : null;
    order.splice(before ? order.indexOf(before) : order.length, 0, t);
    S.terms = order;
    renderTermTabs();
    saveClaudeSessions();
  };
  window.addEventListener('pointermove', move, true);
  window.addEventListener('pointerup', up, true);
}

function renderTermTabs() {
  termStripRender();
  if (typeof promptsButtons === 'function') promptsButtons(); // ⌘↑ / ⌘↓ on the strip
  // Not under the name being typed (a status update would drop it), nor under a tab being dragged.
  if (S.renamingTerm || S.draggingTerm) return;
  const list = $('#term-tab-list');
  list.replaceChildren(...S.terms.map((t) => {
    const el = document.createElement('div');
    el.className = `ttab wb-term-tab${t === S.activeTerm ? ' active' : ''}${t.exited ? ' exited' : ''}`;
    el.setAttribute('role', 'tab');
    // A shell tab with Claude Code running in it looks like a Claude Code tab.
    el.appendChild(agentMark(t.kind === 'shell' && t.sessionId ? 'claude' : AGENT_UI[t.kind] || String(t.kind).startsWith('install:') ? t.kind : 'shell'));
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = termName(t) + (t.exited ? ' (exited)' : '');
    el.title = `${termName(t)}\nDouble-click to rename`;
    el.appendChild(name);
    // Its own copy of the project: the branch it works on (chat-copy.js).
    if (t.copy && typeof copyTag === 'function') el.appendChild(copyTag(`⎇ ${t.copy.branch}`, `Works in its own copy of the project, on ${t.copy.branch}`));
    // The tab says what the session is and how full its context is; how it runs (account, browser tools,
    // permission mode, secrets, sandbox) is behind one button, with a dot when something risky is on.
    const badge = typeof termUsageBadge === 'function' ? termUsageBadge(t) : null;
    if (badge) el.appendChild(badge);
    const rc = termRcBadge(t);
    if (rc) el.appendChild(rc);
    // Stopped by its usage limit: when it goes on by itself (limit-resume.js).
    const paused = typeof limitPaused === 'function' ? limitPaused(t) : null;
    if (paused) {
      const p = document.createElement('span');
      p.className = 'tab-paused';
      p.textContent = `⏸ ${limitClock(paused.until)}`;
      p.title = `Hit its usage limit. ${paused.words}: Meridian types “continue” then.`;
      el.appendChild(p);
    }
    el.appendChild(termSettingsButton(t));
    // Its ⋯ menu (chat-actions.js): rename, restart, open on phone, settings, close.
    if (typeof chatMoreButton === 'function') el.appendChild(chatMoreButton(t, 'strip'));
    const x = document.createElement('button');
    x.className = 'tab-close'; x.title = t.exited ? wbLabel('Close') : wbLabel('Stop and close'); x.innerHTML = icon('x', 12);
    el.appendChild(x);
    // A double click renames: told by the click count, since the first click redraws the tabs.
    el.addEventListener('pointerdown', (e) => dragTermTab(el, t, e));
    el.addEventListener('click', (e) => {
      // The click that ends a drag isn't one.
      if (Date.now() - (S.termDraggedAt || 0) < 300) return;
      if (e.target.closest('.tab-close')) killTerm(t);
      else if (e.target.closest('.tab-settings')) termSettings(t, e.target.closest('.tab-settings'));
      else if (e.target.closest('.tab-rc')) termSettings(t, e.target.closest('.tab-rc'));
      else if (e.detail === 2 && !e.target.closest('.tab-usage, .tab-rc')) renameTerm(t);
      else if (e.detail < 2) reposShow(t);
    });
    el.addEventListener('mousedown', (e) => { if (e.button === 1) { e.preventDefault(); killTerm(t); } });
    el.addEventListener('contextmenu', (e) => {
      if (typeof chatMenu !== 'function' || e.target.closest('.rename')) return;
      e.preventDefault();
      chatMenu(t, { x: e.clientX, y: e.clientY }, 'strip');
    });
    return el;
  }));
  $('#term-empty').hidden = S.terms.length > 0 && !!S.activeTerm;
  renderTermStart();
  sendMissionNames();
  if (typeof chatsAfterTabs === 'function') chatsAfterTabs(); // the Chats list
  if (typeof chatAfterTabs === 'function') chatAfterTabs(); // the MCP banner (chat-actions.js)
}

// ---------------------------------------------------------------- a terminal's settings

// What is risky about how a session runs, in words (a dot on its tab says so).
function termRisks(t) {
  const out = [];
  if (t.permissionMode === 'bypassPermissions') out.push(wbLabel('Bypass: it runs commands and changes files without asking'));
  if (t.browserTools && S.info?.agentAccess === 'full') out.push(wbLabel('Browser tools: full control, it acts in the browser without asking'));
  return out;
}

// The account a session actually runs as: the one it was resumed under, else the space's.
const termAccount = (t) => t.resumedWith || t.account || '';

// Whether the tab has settings to show: agents always; a shell when it has secrets or a sandbox.
const termHasSettings = (t) => t.kind !== 'shell' || !!t.sessionId || !!t.secrets?.length || !!t.sandbox;

function termSettingsButton(t) {
  const b = document.createElement('button');
  const risks = termRisks(t);
  b.className = `tab-settings${risks.length ? ' risky' : ''}`;
  b.hidden = !termHasSettings(t);
  b.innerHTML = `${icon('sliders', 12)}<span class="risk-dot"></span>`;
  b.title = (risks.length ? `${risks.join('\n')}\n\n` : '') + wbLabel('Session settings: account, browser tools, permissions, secrets');
  b.setAttribute('aria-label', risks.length ? (WB_KO ? `세션 설정 (위험한 설정 ${risks.length}개 사용 중)` : wbZh(`Session settings (${risks.length === 1 ? 'one risky setting' : 'risky settings'} on)`)) : wbLabel('Session settings'));
  return b;
}

// One panel for how a session runs: each row says what it is in plain words, and what can be
// changed here is changed here (the account and the browser access level live in Settings › AI).
function termSettings(t, anchor) {
  const pop = $('#popover');
  if (!pop.hidden && pop.classList.contains('term-settings') && S.settingsTerm === t) { pop.hidden = true; return; }
  if (S.activeTerm !== t) activateTerm(t);
  // The tabs were drawn again: the button of this tab now.
  anchor = [...document.querySelectorAll('#term-tab-list .ttab')][S.terms.indexOf(t)]?.querySelector('.tab-settings') || anchor;
  S.settingsTerm = t;
  const agent = t.kind !== 'shell' || !!t.sessionId;
  const claude = t.kind === 'claude' || (t.kind === 'shell' && !!t.sessionId);
  const access = S.info?.agentAccess || 'off';
  const rows = [];
  const row = (key, label, value, detail, { risky = false, control = '' } = {}) => rows.push(
    `<div class="ts-row${risky ? ' risky' : ''}" data-row="${key}"><div class="ts-main"><span class="ts-label">${esc(label)}</span>${control || `<span class="ts-val">${esc(value)}</span>`}</div>${detail ? `<div class="ts-detail">${detail}</div>` : ''}</div>`);
  if (agent) {
    const acct = termAccount(t);
    row('account', wbLabel('Account'), acct || wbLabel('Default'), t.resumedWith
      ? (WB_KO ? `이 세션의 기록이 저장된 ${esc(acct)} 계정으로 재개했습니다. 스페이스 계정과 다릅니다.` : wbZh(`Resumed with ${esc(acct)}: the account this session’s history is under, not this space’s.`))
      : acct
        ? (WB_KO ? `설정 › AI에서 이 스페이스에 지정한 ${esc(acct)} 계정으로 실행합니다.` : wbZh(`Runs as your ${esc(acct)} account: this space’s choice in Settings › AI.`))
        : (WB_KO ? `${esc(AGENT_UI[t.kind]?.label || "에이전트")}에 로그인한 계정으로 실행합니다. 설정 › AI에서 스페이스별로 다른 계정을 선택할 수 있습니다.` : wbZh(`Runs as ${esc(AGENT_UI[t.kind]?.label || 'the agent')}’s own sign-in. A space can pick another account in Settings › AI.`)));
    row('browser', wbLabel('Browser tools'), t.browserTools ? ACCESS_LABEL[access] || access : wbLabel('Not connected'),
      t.browserTools ? (WB_KO ? `${esc(ACCESS_DETAIL[access] || "")} 설정 › AI에서 모든 에이전트의 권한을 변경할 수 있습니다.` : wbZh(`${esc(ACCESS_DETAIL[access] || '')} For all agents: change it in Settings › AI.`)) : wbLabel('This session can’t see or use the browser.'),
      { risky: t.browserTools && access === 'full' });
  }
  if (claude) {
    const mode = t.permissionMode || 'default';
    const info = PERMISSION_MODES[mode] || { label: mode, detail: '' };
    const canSwitch = t.kind === 'claude' && !!t.sessionId && !t.exited;
    const options = Object.entries(PERMISSION_MODES).filter(([id, m]) => m.pick || id === mode)
      .map(([id, m]) => `<option value="${id}"${id === mode ? ' selected' : ''}${m.pick ? '' : ' disabled'}>${esc(m.label)}</option>`).join('');
    row('mode', wbLabel('Permissions'), info.label, `${esc(info.detail)}${canSwitch ? wbLabel(' Switching restarts the session where it left off.') : t.kind === 'claude' ? wbLabel(' It can be switched after the session’s first answer.') : ''}`,
      { risky: !!info.risky, control: canSwitch ? `<select class="ts-select" data-setting="mode" title="${wbLabel("Restart this session in another permission mode")}">${options}</select>` : '' });
  }
  if (claude && !t.exited) {
    const on = t.rc === 'on', pending = !on && (t.rcPending || (t.remote && t.rc !== 'off'));
    row('remote', wbLabel('Remote Control'), on ? wbLabel('On') : pending ? wbLabel('Connecting…') : wbLabel('Off'),
      on ? wbLabel('Continue this session on your phone (the Claude app) or at claude.ai/code.')
        : pending ? wbLabel('Claude Code is connecting it; the tab’s RC fills in when it’s on.')
        : wbLabel('Turn it on to continue this session on your phone or at claude.ai/code.'),
      { control: `<span class="ts-val">${on ? wbLabel('On') : pending ? wbLabel('Connecting…') : wbLabel('Off')}</span><button class="ts-switch${on || pending ? ' on' : ''}" role="switch" aria-checked="${on || pending}" data-a="rc" title="${on || pending ? wbLabel('Turn Remote Control off') : wbLabel('Turn Remote Control on')}"><i></i></button>` });
  }
  if (t.secrets?.length) {
    row('secrets', wbLabel('Vault secrets'), (WB_KO ? `이 세션에서 ${t.secrets.length}개 사용 중` : wbZh(`${t.secrets.length} in this session`)),
      (WB_KO ? `환경 변수로 전달하며 값은 숨깁니다. ${t.secrets.map(esc).join(", ")}` : wbZh(`Passed in as environment variables, values hidden: ${t.secrets.map(esc).join(', ')}.`)),
      { control: `<span class="ts-val">${t.secrets.length}</span><button class="btn small ts-link" data-a="vault">${wbLabel("Manage")}</button>` });
  }
  if (t.guard) row('guard', wbLabel('Secret files'), wbLabel('Guarded'), wbLabel('Claude Code asks before it reads .env, keys or credentials files.'));
  const paused = typeof limitPaused === 'function' ? limitPaused(t) : null;
  if (paused) {
    row('limit', wbLabel('Usage limit'), paused.words, wbLabel('It hit its plan’s limit. When the limit resets, Meridian types “continue” and it goes on.'),
      { control: `<span class="ts-val">${esc(paused.words)}</span><button class="btn small ts-link" data-a="nolimit">${wbLabel("Don’t continue")}</button>` });
  }
  if (t.sandbox) row('sandbox', wbLabel('Sandbox'), 'Docker', wbLabel('Only this project is visible to it, nothing else on this computer.'));
  if (t.restoreOffer) {
    const diffs = restoreDiffs(t, t.restoreOffer);
    if (diffs.length) rows.unshift(`<div class="ts-row ts-restore" data-row="restore"><div class="ts-main"><span class="ts-label">${WB_KO ? '이전 설정 · ' : wbZh('Last time: ')}${esc(diffs.map((d) => d.text).join(' · '))}</span><button class="btn small accent" data-a="restore">${wbLabel("Restore as it was")}</button></div>${restoreNotes(t, t.restoreOffer).map((n) => `<div class="ts-detail">${esc(n)}</div>`).join('')}</div>`);
  }
  const insights = agent && typeof openPanel === 'function';
  const close = popover(anchor, `<div class="ts"><div class="ts-head"><b>${esc(termName(t))}</b><span class="muted">${esc(AGENT_UI[t.kind]?.label || 'Terminal')}${t.model ? ` · ${esc(t.model)}` : ''}</span></div>
    ${rows.join('')}
    <div class="ts-foot">${insights ? `<button class="btn small" data-a="insights">${wbLabel("Context Insights")}</button>` : ''}<button class="btn small" data-a="rename">${wbLabel("Rename")}</button></div></div>`, (p, done) => {
    p.classList.add('term-settings');
    // On the panel's content (new each time), not on the popover, which stays.
    $('.ts', p).addEventListener('click', async (e) => {
      const a = e.target.closest('[data-a]')?.dataset.a;
      if (!a) return;
      done();
      if (a === 'vault') openPanel('secrets');
      if (a === 'nolimit') limitCancel(t);
      if (a === 'insights') { if (typeof CI !== 'undefined') CI.termId = t.id; openPanel('insights'); }
      if (a === 'rename') renameTerm(t);
      if (a === 'rc') toggleRemoteControl(t);
      if (a === 'restore') restoreAsItWas(t);
    });
    $('[data-setting="mode"]', p)?.addEventListener('change', async (e) => {
      const want = e.target.value;
      done();
      if (!(await restartWithMode(t, want))) e.target.value = t.permissionMode || 'default';
    });
  });
  // Above the tab when the panel doesn't fit under it (tabs at the bottom of the window).
  const r = anchor.getBoundingClientRect();
  if (r.bottom + 8 + pop.offsetHeight > window.innerHeight - 8) pop.style.top = Math.max(8, r.top - 8 - pop.offsetHeight) + 'px';
  return close;
}

// Mission Control shows each session under the name on its tab (only when one changes).
let lastMissionNames = '';
function sendMissionNames() {
  if (typeof wb.missionNames !== 'function') return;
  const names = Object.fromEntries(S.terms.filter((t) => t.id && !t.exited).map((t) => [t.id, termName(t) || '']));
  const key = JSON.stringify(names);
  if (key === lastMissionNames) return;
  lastMissionNames = key;
  wb.missionNames(names).catch(() => {});
}

// A project with no terminal yet: one big button for the agent that's installed (the first of Claude Code,
// Codex, Gemini), so starting takes one click.
function renderTermStart() {
  const box = $('#term-start');
  if (!box) return;
  const kind = agentKinds().find((id) => S.info?.agents?.[id]?.installed);
  box.innerHTML = '';
  if (!kind || S.terms.length) return;
  const b = document.createElement('button');
  b.className = 'btn accent big term-start-btn';
  b.append(agentMark(kind), document.createTextNode(WB_KO ? `${AGENT_UI[kind].label} 시작` : wbZh(`Start ${AGENT_UI[kind].label}`)));
  b.addEventListener('click', () => launch(kind));
  box.appendChild(b);
  if (kind === 'claude') box.appendChild(resumeButton('btn big term-resume-btn'));
  iconize(box);
}

// Claude Code's list of this project's recent sessions (also ones whose tab was closed), to pick one up.
function resumeButton(className) {
  const b = document.createElement('button');
  b.className = className;
  const mark = document.createElement('span');
  mark.className = 'ic-slot';
  mark.dataset.icon = 'history';
  mark.dataset.size = '15';
  const label = document.createElement('span');
  label.textContent = wbLabel('Resume Claude Code…');
  b.append(mark, label);
  b.title = wbLabel('Pick up a recent Claude Code session in this project');
  b.addEventListener('click', () => resumeClaude());
  return b;
}

// "3 h ago", "yesterday", "12 Nov".
function sessionWhen(ms) {
  const d = Date.now() - ms;
  if (d < 60_000) return 'just now';
  if (d < 3_600_000) return `${Math.round(d / 60_000)} min ago`;
  if (d < 86_400_000) return `${Math.round(d / 3_600_000)} h ago`;
  if (d < 2 * 86_400_000) return 'yesterday';
  return new Date(ms).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

// Sessions are kept per Claude account (config folder): a space that now runs another account would
// see none of its earlier sessions in Claude Code's own list. With sessions under the person's other
// accounts, Meridian lists them all, each under its account's name; one picked there goes on under
// that account. Otherwise Claude Code's own list, as before.
async function resumeClaude() {
  let data = null;
  try { data = await wb.claudeAccountSessions(); } catch { data = null; }
  const accounts = Array.isArray(data?.accounts) ? data.accounts : [];
  const others = accounts.filter((a) => !a.current && a.sessions.length);
  if (accounts.length < 2 || !others.length) return launch('claude', { resume: true });
  const cur = accounts.find((a) => a.current);
  const item = (a, x) => `<button class="resume-item" data-id="${esc(x.id)}" data-account="${esc(a.id)}">
      <span class="resume-text"><span class="resume-title">${esc(x.title || `Session ${x.id.slice(0, 8)}`)}</span>${x.firstMessage && x.firstMessage !== x.title ? `<span class="resume-first">${esc(x.firstMessage)}</span>` : ''}</span>
      <span class="resume-when">${esc(sessionWhen(x.modified))}</span></button>`;
  const group = (a, head) => `<div class="resume-group" data-account="${esc(a.id)}"><div class="resume-head">${esc(head)}</div>
      ${a.sessions.slice(0, 10).map((x) => item(a, x)).join('') || `<div class="resume-none">${wbLabel("No sessions in this project yet")}</div>`}</div>`;
  return new Promise((resolve) => {
    modal(`<h3>${wbLabel("Resume Claude Code")}</h3>
      <div class="resume-list">
        ${cur ? group(cur, cur.label) : ''}
        ${others.map((a) => group(a, `Earlier sessions under ${a.label}`)).join('')}
      </div>
      <div class="modal-actions"><button class="btn" data-a="native">${wbLabel("Claude Code’s own list…")}</button><button class="btn" data-a="cancel">${wbLabel('Cancel')}</button></div>`, (m, close) => {
      m.classList.add('wide');
      // (#modal is shared: this list's listeners must not answer the next modal.)
      let done = false;
      const finish = () => { if (done) return false; done = true; close(); return true; };
      m.addEventListener('click', async (e) => {
        const pick = e.target.closest('.resume-item');
        const a = e.target.closest('[data-a]')?.dataset.a;
        if ((!pick && !a) || !finish()) return;
        if (a === 'native') return resolve(await launch('claude', { resume: true }));
        if (!pick) return resolve(null);
        const account = accounts.find((x) => x.id === pick.dataset.account);
        const mine = !account || account.current;
        const t = await launch('claude', { resumeId: pick.dataset.id, ...(mine ? {} : { accountId: account.id, accountLabel: account.label }) });
        // Its session (and account) kept for the next start right away.
        if (t) saveClaudeSessions();
        resolve(t);
      });
      m.addEventListener('keydown', (e) => { if (e.key === 'Escape' && finish()) resolve(null); });
      $('#modal-overlay').addEventListener('dismiss', () => { done = true; resolve(null); }, { once: true });
    });
  });
}

function layoutTerminals() { renderTermTabs(); fitActive(); }

async function reattachTerminals() {
  let list = [];
  // Not knowing isn't "none": no saved chat starts again next to a running one.
  try { list = await wb.ptyList(); } catch { return -1; }
  for (const info of list) {
    if (S.terms.some((t) => t.id === info.id)) continue;
    // Closed by hand while this page was away (⇧⌘T's minute, chat-reopen.js): stopped now.
    if (info.meta?.closed === true) { if (typeof reopenParked !== 'function' || !reopenParked(info.id)) wb.ptyKill(info.id).catch(() => {}); continue; }
    // An install run from the welcome screen stays there (or, once it ended, is done): not a tab.
    if (String(info.kind).startsWith('install:') && (S.installs.has(info.id) || info.exited)) continue;
    const t = mountTerm(info);
    if (info.scrollback) t.xterm.write(info.scrollback);
    if (info.exited) t.xterm.writeln(`\r\n\x1b[2m[process exited — press Enter to restart]\x1b[0m`);
    else redrawTerm(t);
  }
  const own = S.terms.filter((t) => t.root === S.project?.root);
  if (own.length) activateTerm(own[own.length - 1]);
  // Shell chats back from a closed Workbench tab: what they had to bring back, from the saved sessions.
  if (S.terms.some((t) => t.shellKey) && typeof resumeEntry === 'function') {
    const saved = await wb.claudeSessions().catch(() => []);
    for (const s of saved || []) {
      const t = s?.kind === 'shell' && S.terms.find((x) => x.shellKey === s.id);
      if (!t) continue;
      if (Array.isArray(s.argv) && s.argv.length) t.resumeRec = { pid: '', argv: s.argv, cwd: typeof s.cwd === 'string' ? s.cwd : '' };
      else if (typeof s.last === 'string' && s.last) { t.running = true; t.cmdLine = s.last; }
    }
  }
  return list.length;
}

// Agent tabs come back after the browser restarts (an update, say): each project remembers its
// Claude Code and Codex sessions — the id (Claude Code's status line, Codex's notify), the permission
// mode its hooks report, its model, whether Remote Control was on, a name given by hand — and when
// the Workbench opens the project with no terminals running, they open again resumed
// (`claude --resume <id>`, `codex resume <id>`), in the same order. A tab closed by hand is forgotten.
// Bypass comes back only for a session the person put in bypass (Meridian's "Restart with bypass",
// or Claude Code's own mode switch, which its hooks report).
// The other agents pick a conversation up by its id too (agents.cc CanResumeById); Gemini, Qwen Code,
// Copilot, OpenCode and Droid are asked for it (their own records say it: watchAgentSessions), Grok Build
// starts under an id Meridian gave it. They wait for the next message: only Claude Code and Codex are
// told to continue.
const RESUME_AGENTS = ['claude', 'codex', 'gemini', 'copilot', 'opencode', 'qwen', 'grok', 'droid'];
const SESSION_ASKED = ['gemini', 'copilot', 'opencode', 'qwen', 'droid'];
const FORKS = ['claude', 'codex', 'opencode', 'grok', 'droid'];
const RESUMABLE = (t) => t.kind === 'shell' || RESUME_AGENTS.includes(t.kind);
// The agent a chat comes back as (Claude Code started by hand in a shell tab: a Claude Code chat).
const resumeKind = (t) => (RESUME_AGENTS.includes(t.kind) ? t.kind : 'claude');

// Every repository whose chats are open here, not only the one on screen: a chat closed (or /clear'ed)
// from the list while another repository was open is remembered for its own.
function saveClaudeSessions() {
  for (const t of S.terms) syncTermMeta(t);
  if (S.restoringSessions || typeof wb.saveClaudeSessions !== 'function') return;
  for (const root of S.sessionsKnown) saveSessionsOf(root);
}

function saveSessionsOf(root) {
  // (Claude Code started by hand in a shell tab too, while it runs there.)
  const list = S.terms.filter((t) => RESUMABLE(t) && t.root === root && t.sessionId && !t.closed)
    .map((t) => ({ id: t.sessionId, name: t.custom || '', mode: resumeKind(t) === 'claude' ? t.permissionMode || '' : '', kind: resumeKind(t), model: t.model || '', remote: !!t.remote, ...(t.accountId ? { account: t.accountId } : {}), ...(t.studio ? { studio: true, ...(t.taskDir ? { taskDir: t.taskDir } : {}) } : {}),
      ...(t.unread ? { unread: true } : {}), ...(t.muted ? { muted: true } : {}), ...(t.copy ? { copy: t.copy.slug } : {}) }));
  // Shell chats with a program to bring back after the Mac restarts (chat-resume.js).
  if (typeof resumeEntry === 'function') {
    for (const t of S.terms) {
      if (t.root !== root || t.closed) continue;
      const e = resumeEntry(t);
      if (e) { list.push(e); syncTermMeta(t); }
    }
  }
  rememberSessions(root);
  const key = JSON.stringify(list);
  if (S.savedSessions.get(root) === key) return;
  S.savedSessions.set(root, key);
  wb.saveClaudeSessions(list, root).catch(() => { S.savedSessions.delete(root); });
}

// What this page knows about a terminal goes with it while the Workbench tab is closed.
function syncTermMeta(t) {
  if (typeof wb.ptyMeta !== 'function' || t.closed) return;
  const meta = { name: t.custom || '', sessionId: t.sessionId || '', mode: t.permissionMode || '', model: t.model || '', remote: !!t.remote, ...(t.studio ? { studio: true, ...(t.taskDir ? { taskDir: t.taskDir } : {}) } : {}),
    // Unread and muted (chat-unread.js).
    ...(t.unread ? { unread: true } : {}), ...(t.muted ? { muted: true } : {}),
    // Its own copy of the project (chat-copy.js).
    ...(t.copy ? { copy: t.copy.slug } : {}),
    // A shell's OSC 7577 token and key (chat-resume.js).
    ...(t.resumeToken ? { rt: t.resumeToken } : {}), ...(t.shellKey ? { sk: t.shellKey } : {}), ...(t.noResume ? { noResume: true } : {}) };
  const key = JSON.stringify(meta);
  if (t.metaKey === key) return;
  t.metaKey = key;
  wb.ptyMeta(t.id, meta).catch(() => { t.metaKey = ''; });
}

// The status line told us a terminal's session id (it changes on /clear, so keep following it).
function noteClaudeSessions(usage) {
  let changed = false;
  const fresh = [];
  for (const t of S.terms) {
    const claude = t.kind === 'claude' || t.kind === 'shell';
    const u = usage?.[t.id];
    const id = u?.session_id;
    if ((claude || t.kind === 'codex') && typeof id === 'string' && id && id !== t.sessionId) { t.sessionId = id; changed = true; if (claude) fresh.push(t); }
    // Gemini, Qwen Code and Droid name it with each turn: surer than looking for its record.
    if (SESSION_ASKED.includes(t.kind) && typeof id === 'string' && id) {
      t.saidSession = true;
      if (id !== t.sessionId) {
        if (t.sessionId && typeof stSessionChanged === 'function') stSessionChanged(t);
        t.sessionId = id;
        syncTermMeta(t);
        changed = true;
      }
    }
    // The permission mode it's in (bypass, auto, accept edits…), to resume it in the same one.
    const mode = u?.permission_mode;
    if (claude && typeof mode === 'string' && mode && mode !== t.permissionMode) { t.permissionMode = mode; changed = true; }
    // Its model, to resume it with the same one.
    const model = u?.model_id;
    if (claude && typeof model === 'string' && model && model !== t.model) { t.model = model; changed = true; }
    // Claude Code quit in a shell tab: the shell stays, nothing to bring back.
    if (t.kind === 'shell' && t.sessionId && !u) { t.sessionId = ''; t.permissionMode = ''; t.model = ''; t.remote = false; changed = true; }
  }
  // Before this tab's state is remembered over the one it had.
  for (const t of fresh) offerRestore(t);
  if (changed) { saveClaudeSessions(); renderTermTabs(); }
}

// Remote Control switched on in a Claude Code session (/remote-control, /rc): it comes back with it on.
// (What was typed here, and what Claude Code prints about it: see termRcScan.)
function noteTyped(t, data) {
  if (!(t.kind === 'claude' || (t.kind === 'shell' && t.sessionId))) return;
  if (data.startsWith('\x1b')) return;
  for (const ch of data) {
    if (ch === '\r') {
      const line = (t.typed || '').trim();
      t.typed = '';
      if (/^\/(remote-control|remote|rc)\b/.test(line) && !t.remote) { t.remote = true; saveClaudeSessions(); }
    } else if (ch === '\x7f') t.typed = (t.typed || '').slice(0, -1);
    else if (ch === '\x03' || ch === '\x15') t.typed = '';
    else if (ch >= ' ' && (t.typed || '').length < 200) t.typed = (t.typed || '') + ch;
  }
}

// ---------------------------------------------------------------- Remote Control

// Claude Code's Remote Control (continue the session on the phone or at claude.ai/code) tells only
// in the terminal whether it is connected: "/remote-control is active · Continue here, on your
// phone, or at …" once when it starts, "Remote Control disconnected." and the like when not, and,
// for as long as it is on, a badge in its footer: "/rc active", "/rc connecting…", "/rc reconnecting",
// "/rc failed" (Claude Code 2.1.332; its status line has no field for it). A session started with
// Remote Control on may never print the long line, only the badge. The lowest such line on the
// screen says (the footer is at the bottom, so its badge wins).
const RC_ON = /\/remote-control is active|\/remote-control session is active|Continue here, on your phone|\/rc active\b|Remote Control on(?! (?:this|your|the|a)\b)/;
const RC_PENDING = /\/rc (?:connecting|reconnecting)/;
const RC_OFF = /Remote Control (?:disconnected|is not connected|session expired|was turned off|is off\b|requires|needs a|is only available|is not available|is disabled|is turned off|cannot be enabled|not enabled|not started here|initialization failed)|Not connected · \/remote-control|Run \/remote-control to retry|\/rc failed|disabled after repeated failures|\/remote-control is no longer active/;
const termIsClaude = (t) => t.kind === 'claude' || (t.kind === 'shell' && !!t.sessionId);

function termRcSoon(t) {
  if (!termIsClaude(t) || t.rcTimer) return;
  t.rcTimer = setTimeout(() => { t.rcTimer = 0; termRcScan(t); }, 250);
}

function termRcScan(t) {
  if (t.closed) return;
  const buf = t.xterm.buffer.active;
  let state = '';
  for (let i = buf.length - 1, n = 0; i >= 0 && n < 120 && !state; i--, n++) {
    const line = buf.getLine(i)?.translateToString(true) || '';
    if (RC_OFF.test(line)) state = 'off';
    else if (RC_ON.test(line)) state = 'on';
    else if (RC_PENDING.test(line)) state = 'pending';
  }
  // Claude Code says it on the screen once, when it connects; when that has scrolled away (and its
  // footer shows no badge, as with a custom status line), the session's transcript still says.
  if (!state) { termRcFromTranscript(t); return; }
  termRcSet(t, state);
}

function termRcFromTranscript(t) {
  if (typeof wb.remoteControlState !== 'function' || t.rcAsked > Date.now() - 15000) return;
  t.rcAsked = Date.now();
  Promise.resolve(wb.remoteControlState(t.id)).then((s) => {
    if ((s === 'on' || s === 'off') && !t.closed) termRcSet(t, s);
  }).catch(() => {});
}

function termRcSet(t, state) {
  // Just switched: the line from before the switch is still on the screen for a moment.
  if (t.rcHeld && Date.now() - t.rcHeld.at < 10000 && (state === t.rcHeld.was || (t.rcHeld.was === 'on' && state === 'pending'))) return;
  // Connecting (or reconnecting) is on as far as a restart goes: it comes back with Remote Control.
  const remote = state !== 'off', pending = state === 'pending';
  if (state === t.rc && t.remote === remote && !!t.rcPending === pending) return;
  t.rc = state;
  t.rcPending = pending;
  t.remote = remote;
  saveClaudeSessions();
  renderTermTabs();
}

// On the tab: filled when connected, an outline when off (on the active tab only, to stay calm).
function termRcBadge(t) {
  if (!termIsClaude(t) || t.exited) return null;
  const on = t.rc === 'on';
  const pending = !on && (t.rcPending || (t.remote && t.rc !== 'off'));
  const el = document.createElement('span');
  el.className = `tab-rc${on ? ' on' : pending ? ' pending' : ' off'}`;
  el.textContent = 'RC';
  el.title = on ? 'Remote Control: on — continue this session on your phone or at claude.ai/code'
    : pending ? 'Remote Control: connecting…'
    : 'Remote Control: off — turn it on in this tab’s settings to continue on your phone';
  return el;
}

// One click: Claude Code's own command, typed into the session (on when off, and off when on).
function toggleRemoteControl(t) {
  if (!termIsClaude(t) || t.exited) return;
  const on = t.rc === 'on' || (t.remote && t.rc !== 'off');
  t.rcPending = !on;
  t.rcHeld = { at: Date.now(), was: on ? 'on' : 'off' };
  setTimeout(() => termRcScan(t), 10500);
  if (on) { t.remote = false; t.rc = 'off'; } else t.remote = true;
  if (typeof typeRequest === 'function') typeRequest(t, '/remote-control');
  else { wb.ptyWrite(t.id, '/remote-control'); setTimeout(() => wb.ptyWrite(t.id, '\r'), 150); }
  saveClaudeSessions();
  renderTermTabs();
}

// ---------------------------------------------------------------- "Restore as it was"

// What each Claude Code session of a project last ran with (its name, permission mode, model, Remote
// Control, the account and browser access level it had), kept in this profile, so a session picked
// up again with Resume can come back as it was in one click.
const HISTORY_MAX = 200;
function sessionHistory(root) {
  try { return JSON.parse(load(`sessions.${root}`) || '{}') || {}; } catch { return {}; }
}
function rememberSessions(root) {
  const all = sessionHistory(root);
  let changed = false;
  for (const t of S.terms) {
    if (!termIsClaude(t) || t.root !== root || !t.sessionId || t.closed || t.restoreOffer) continue;
    const prev = all[t.sessionId] || {};
    const next = { name: t.custom || prev.name || '', mode: t.permissionMode || '', model: t.model || '', remote: !!t.remote,
      account: termAccount(t), access: t.browserTools ? S.info?.agentAccess || '' : '' };
    if (JSON.stringify({ ...prev, at: 0 }) === JSON.stringify({ ...next, at: 0 })) continue;
    all[t.sessionId] = { ...next, at: Date.now() };
    changed = true;
  }
  if (!changed) return;
  const ids = Object.keys(all).sort((a, b) => (all[b].at || 0) - (all[a].at || 0));
  for (const id of ids.slice(HISTORY_MAX)) delete all[id];
  store(`sessions.${root}`, JSON.stringify(all));
}

// What differs between a tab and how its session last ran, in words; [] when nothing does.
function restoreDiffs(t, h) {
  const out = [];
  if (h.name && h.name !== t.custom) out.push({ key: 'name', text: `named “${h.name}”` });
  const mode = h.mode || 'default', now = t.permissionMode || 'default';
  if (mode !== now && PERMISSION_MODES[mode]?.pick) out.push({ key: 'mode', restart: true, text: PERMISSION_MODES[mode].label });
  if (h.model && h.model !== t.model) out.push({ key: 'model', restart: true, text: h.model });
  if (h.remote && !t.remote) out.push({ key: 'remote', text: 'Remote Control on' });
  return out;
}
// What Meridian can't put back from here (the space's account, the browser access level): said, not done.
function restoreNotes(t, h) {
  const out = [];
  if ((h.account || '') !== termAccount(t)) out.push((WB_KO ? `이전 계정은 ‘${h.account || "기본 계정"}’, 현재 계정은 ‘${termAccount(t) || "기본 계정"}’입니다. 재개 목록은 계정별로 표시됩니다. 설정 › AI에서 스페이스 계정을 변경할 수 있습니다.` : wbZh(`It ran as ${h.account || 'the default'} account (now ${termAccount(t) || 'the default'}; Resume lists each account’s sessions, and a space’s account is set in Settings › AI).`)));
  if (h.access && t.browserTools && h.access !== (S.info?.agentAccess || '')) out.push((WB_KO ? `이전 브라우저 도구 권한은 ‘${ACCESS_LABEL[h.access] || h.access}’입니다. 현재 권한은 ‘${ACCESS_LABEL[S.info?.agentAccess] || "꺼짐"}’이며 설정 › AI에서 변경할 수 있습니다.` : wbZh(`Browser tools were “${ACCESS_LABEL[h.access] || h.access}” (now “${ACCESS_LABEL[S.info?.agentAccess] || 'Off'}”; change it in Settings › AI).`)));
  return out;
}

function offerRestore(t) {
  if (!termIsClaude(t) || t.restoredFrom === t.sessionId || !t.root) return;
  const h = sessionHistory(t.root)[t.sessionId];
  if (!h) return;
  const diffs = restoreDiffs(t, h);
  if (!diffs.length) return;
  t.restoreOffer = { ...h, id: t.sessionId };
  showRestoreBar(t);
}

function showRestoreBar(t) {
  hideRestoreBar(t);
  const h = t.restoreOffer;
  if (!h) return;
  const diffs = restoreDiffs(t, h);
  const bar = document.createElement('div');
  bar.className = 'restored-bar restore-as-was';
  const msg = document.createElement('span');
  msg.className = 'msg';
  msg.textContent = `This session ran ${diffs.map((d) => d.text).join(' · ')}`;
  const notes = restoreNotes(t, h);
  msg.title = [`Last time: ${diffs.map((d) => d.text).join(', ')}.`, ...(diffs.some((d) => d.restart) ? ['Restoring restarts the session where it left off.'] : []), ...notes].join('\n');
  const go = document.createElement('button');
  go.className = 'btn small accent';
  go.dataset.a = 'restore';
  go.textContent = wbLabel('Restore as it was');
  go.addEventListener('click', () => restoreAsItWas(t));
  const x = document.createElement('button');
  x.className = 'icon-btn small';
  x.dataset.a = 'dismiss';
  x.title = wbLabel('Keep it as it is now');
  x.innerHTML = icon('x', 12);
  x.addEventListener('click', () => { t.restoreOffer = null; hideRestoreBar(t); saveClaudeSessions(); t.xterm.focus(); });
  bar.append(msg, go, x);
  t.el.appendChild(bar);
  t.restoreBar = bar;
}
function hideRestoreBar(t) { t.restoreBar?.remove(); t.restoreBar = null; }

// Everything the session had, back: the name here; mode and model by starting it again with them
// (and Remote Control with them, then); Remote Control alone by typing its command.
async function restoreAsItWas(t) {
  const h = t.restoreOffer;
  if (!h) return false;
  const diffs = restoreDiffs(t, h);
  t.restoreOffer = null;
  hideRestoreBar(t);
  if (diffs.some((d) => d.key === 'name')) saveTermName(t, h.name);
  if (diffs.some((d) => d.restart) && t.kind === 'claude') {
    return !!(await restartSession(t, { mode: h.mode || '', model: h.model || t.model || '', remote: !!h.remote || !!t.remote, name: h.name || t.custom || '' }));
  }
  if (diffs.some((d) => d.key === 'remote')) toggleRemoteControl(t);
  saveClaudeSessions();
  renderTermTabs();
  return true;
}

// `saved`: the list as it was, when some of its chats still run. Only the agents' chats missing here
// open again, each in its place; the chat in front stays there.
async function restoreClaudeSessions(root, saved = null) {
  let list = saved;
  if (!list) try { list = (await wb.claudeSessions()) || []; } catch { return; }
  list = list.filter((s) => s && /^[\w-]{1,80}$/.test(String(s.id)));
  const order = list.map((s) => String(s.id));
  const front = saved ? S.activeTerm : null;
  if (saved) list = list.filter((s) => s.kind !== 'shell' && !S.terms.some((t) => t.sessionId === String(s.id)));
  else S.savedSessions.set(root, JSON.stringify(list));
  if (!list.length) { S.sessionsKnown.add(root); return; }
  // Sessions resumed under another account: Meridian learns the accounts first.
  if (list.some((s) => typeof s.account === 'string')) { try { await wb.claudeAccountSessions(); } catch {} }
  S.restoringSessions = true;
  let whole = true;
  try {
    for (const s of list) {
      // Left half way: the saved list stays as it was, and the next visit brings back the rest.
      if (S.project?.root !== root) { whole = false; break; }
      // A shell chat with a program to bring back (chat-resume.js).
      if (s.kind === 'shell') { if (typeof resumeRestore === 'function') await resumeRestore(s); continue; }
      const kind = RESUME_AGENTS.includes(s.kind) ? s.kind : 'claude';
      if (S.info?.agents?.[kind]?.installed === false) continue;
      const t = await launch(kind, {
        resumeId: String(s.id), resumeMode: typeof s.mode === 'string' ? s.mode : '', resumeModel: typeof s.model === 'string' ? s.model : '',
        resumeRemote: s.remote === true, name: typeof s.name === 'string' ? s.name.slice(0, 80) : '', restored: true,
        accountId: kind === 'claude' && typeof s.account === 'string' ? s.account : undefined,
        ...(s.studio === true ? { studio: true, taskDir: typeof s.taskDir === 'string' ? s.taskDir : '' } : {}),
        ...(typeof s.copy === 'string' && s.copy ? { copy: s.copy } : {}),
      });
      // Unread and muted, as they were (chat-unread.js).
      if (t) { t.unread = s.unread === true; t.muted = s.muted === true; syncTermMeta(t); }
      if (t && saved) {
        // Before the first chat that came after it.
        const later = new Set(order.slice(order.indexOf(String(s.id)) + 1));
        S.terms.splice(S.terms.indexOf(t), 1);
        const at = S.terms.findIndex((x) => later.has(x.sessionId));
        S.terms.splice(at < 0 ? S.terms.length : at, 0, t);
      }
    }
  } finally { S.restoringSessions = false; if (whole) S.sessionsKnown.add(root); }
  if (front && S.terms.includes(front)) activateTerm(front);
  saveClaudeSessions();
}

// A session reopened after a restart goes on where it was: "continue" is its first prompt (never the
// last prompt again), given on its command line (launch → ptyCreate resumeContinue). Typed into the
// terminal, it came before Claude Code's prompt was ready and stayed there unsent (07.12).
function continueAfterRestart(t, kind) {
  if (kind !== 'claude' && kind !== 'codex') { t.xterm.writeln('\x1b[2mRestored after Meridian restarted.\x1b[0m'); return; }
  t.xterm.writeln('\x1b[2mRestored after Meridian restarted — continuing.\x1b[0m');
}

// Which session an agent is in, by its own record (it begins with the first message, and /clear begins
// another): asked again only when the agent printed something since, and once more after that (the
// record may be written after the last thing on the screen).
async function watchAgentSessions() {
  if (typeof wb.studioAgentSession !== 'function') return;
  let changed = false;
  // Two chats of one agent: a new session is the one's that printed last, so it is asked first, and a
  // quiet one that knows its own isn't asked after it.
  const asked = S.terms.filter((t) => SESSION_ASKED.includes(t.kind) && !t.closed && !t.exited).sort((a, b) => (b.printedAt || 0) - (a.printedAt || 0));
  for (const t of asked) {
    if (!t.sessionDue || t.sessionAsking) continue;
    t.sessionDue -= 1;
    if (t.sessionId && t.sessionDue === 0 && asked.some((x) => x.kind === t.kind && x.root === t.root && (x.printedAt || 0) > (t.printedAt || 0))) continue;
    t.sessionAsking = true;
    try {
      const id = await wb.studioAgentSession(t.id);
      if (typeof id === 'string' && /^[\w-]{1,80}$/.test(id) && id !== t.sessionId && !t.saidSession && !t.closed) {
        if (t.sessionId && typeof stSessionChanged === 'function') stSessionChanged(t);
        t.sessionId = id;
        syncTermMeta(t);
        changed = true;
      }
    } catch {} finally { t.sessionAsking = false; }
  }
  if (changed) { saveClaudeSessions(); renderTermTabs(); }
}

function initTerminals() {
  setInterval(watchAgentSessions, 3000);
  wb.onPtyData(({ id, data }) => {
    const t = S.terms.find((x) => x.id === id);
    if (t) { t.sessionDue = 2; t.printedAt = Date.now(); t.xterm.write(data, () => termRcSoon(t)); }
    else if (typeof reopenParked === 'function' && reopenParked(id)) reopenParked(id).xterm.write(data);
    else S.installs.get(id)?.xterm.write(data);
    devServerSeen(data, id);
  });
  wb.onPtyExit(({ id, code }) => {
    const run = S.installs.get(id);
    if (run) { installEnded(run, code); return; }
    const t = S.terms.find((x) => x.id === id) || (typeof reopenParked === 'function' ? reopenParked(id) : null);
    if (!t) return;
    if (String(t.kind).startsWith('install:')) {
      t.exited = { code };
      t.agent = t.kind.slice(8);
      t.xterm.writeln(`\r\n\x1b[2m[${code ? `the installer stopped with code ${code}` : 'done'} — press Enter to run it again]\x1b[0m`);
      renderTermTabs();
      installEnded(t, code);
      return;
    }
    t.exited = { code };
    t.xterm.writeln(`\r\n\x1b[2m[process exited${code ? ` with code ${code}` : ''} — press Enter to restart]\x1b[0m`);
    renderTermTabs();
    // Workbench Pro: the sandbox image build finished — start the sandbox it was built for.
    if (t.then && code === 0) { t.xterm.writeln(`\x1b[2mImage ready — starting ${AGENT_UI[t.then]?.label || t.then}…\x1b[0m`); launch(t.then); }
  });
  $('#term-new').addEventListener('click', () => launch('shell'));
  $('#term-toggle').addEventListener('click', () => {
    const area = $('#term-area');
    area.classList.toggle('collapsed');
    $('#term-toggle').title = area.classList.contains('collapsed') ? wbLabel('Show terminal') : wbLabel('Hide terminal');
    fitActive();
  });
  new ResizeObserver(() => fitActive()).observe($('#term-host'));
  // Back in front after the window changed while the Workbench was a background tab.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) fitActive(); });
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { for (const t of S.terms) t.xterm.options.theme = termTheme(); });
  initTermRemeasure();
}

// ---------------------------------------------------------------- layout: resizable panes

function initGrips() {
  const drag = (grip, onMove) => grip.addEventListener('mousedown', (e) => {
    e.preventDefault();
    grip.classList.add('drag');
    document.body.classList.add('resizing');
    document.body.style.cursor = getComputedStyle(grip).cursor;
    const move = (ev) => onMove(ev);
    const up = () => {
      grip.classList.remove('drag'); document.body.classList.remove('resizing'); document.body.style.cursor = '';
      window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); fitActive();
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  });
  drag($('#tree-grip'), (ev) => {
    const w = Math.min(Math.max(160, ev.clientX), Math.max(200, window.innerWidth * 0.5));
    document.documentElement.style.setProperty('--tree-w', w + 'px');
    store('treeW', w);
  });
  drag($('#term-grip'), (ev) => {
    const rect = $('#center').getBoundingClientRect();
    const h = Math.min(rect.height - 120, Math.max(80, rect.bottom - ev.clientY));
    document.documentElement.style.setProperty('--term-h', h + 'px');
    store('termH', h);
    fitActive();
  });
  const tw = Number(load('treeW')); if (tw) document.documentElement.style.setProperty('--tree-w', tw + 'px');
  const th = Number(load('termH')); if (th) document.documentElement.style.setProperty('--term-h', th + 'px');
}

function store(k, v) { try { localStorage.setItem('wb.' + k, v); } catch {} }
function load(k) { try { return localStorage.getItem('wb.' + k); } catch { return null; } }

// ---------------------------------------------------------------- preview + host messages

// The dev server: a button «Открыть сайт · localhost:3000» once a terminal printed its address (never a
// guessed one); its «…» opens the address field for another one.
const DEV_URL = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]):(\d{2,5})(?:\/[^\s'"<>)\]]*)?/i;
function devServerSeen(data, id) {
  if (!S.project || !/localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]/.test(data)) return;
  const m = data.replace(/\x1b\[[0-9;?]*[A-Za-z]/g, '').match(DEV_URL);
  if (!m) return;
  const url = m[0].replace('0.0.0.0', 'localhost').replace(/[.,;:]+$/, '');
  // A chat with its own copy: its copy's site, offered next to that chat (chat-copy.js).
  const from = id ? S.terms.find((x) => x.id === id) : null;
  if (from?.copy && typeof copySiteSeen === 'function') { copySiteSeen(from, url); return; }
  if (url === S.devServer) return;
  S.devServer = url;
  renderDevSite();
}
function renderDevSite() {
  const url = S.devServer || '';
  const box = $('#dev-site');
  if (!box) return;
  let host = '';
  try { host = new URL(url).host; } catch {}
  box.hidden = !host;
  $('#dev-sep').hidden = !host && $('#preview-form').hidden;
  $('#dev-label').textContent = host ? `${WB_RU ? 'Открыть сайт' : wbLabel('Open site')} · ${host}` : '';
  $('#dev-open').title = WB_RU ? `Ваш сайт из терминала (${url}) — откроется рядом с Workbench` : WB_KO ? `터미널의 사이트(${url})를 워크벤치 옆에 엽니다` : wbZh(`Your site from the terminal (${url}) — opens next to the Workbench`);
  $('#dev-more').title = WB_RU ? 'Другой адрес…' : wbLabel('Another address…');
  fitTopbar();
}

// The top bar never spills under the Studio/Workbench switch or cuts the project's name: short of room,
// the plugin buttons and «Open site» first shrink to their icon (and count, the label on hover), then
// fold into one «…» menu. Level 0 full, 1 compact, 2 folded.
function fitTopbar() {
  const bar = $('#topbar');
  const more = $('#top-more');
  if (!bar || !more) return;
  const folding = $('#plugin-toolbar').childElementCount > 0 || !$('#dev-site').hidden;
  const set = (level) => {
    bar.classList.toggle('tb-compact', level >= 1);
    bar.classList.toggle('tb-fold', level >= 2);
    if (more.hidden !== (level < 2)) more.hidden = level < 2;
  };
  set(0);
  if (!folding || !bar.clientWidth) return;
  const name = $('#project-name');
  const launcher = $('#launcher');
  const tight = () => bar.scrollWidth > bar.clientWidth + 1
    || (name.scrollWidth > name.clientWidth + 1 && name.clientWidth < 140)
    || launcher.scrollWidth > launcher.clientWidth + 1;
  for (let level = 1; level <= 2 && tight(); level++) set(level);
}
let fitTopbarFrame = 0;
function queueFitTopbar() {
  if (fitTopbarFrame) return;
  fitTopbarFrame = requestAnimationFrame(() => { fitTopbarFrame = 0; fitTopbar(); });
}
function openTopMore() {
  const items = [];
  for (const b of $('#plugin-toolbar').querySelectorAll('.plugin-btn')) items.push({ html: b.querySelector('.ic-slot')?.outerHTML || '', label: b.dataset.label || b.textContent, run: () => b.click() });
  if (!$('#dev-site').hidden) {
    items.push({ html: '<span class="ic-slot" data-icon="globe"></span>', label: $('#dev-label').textContent, run: () => $('#dev-open').click() });
    items.push({ html: '', label: $('#dev-more').title, run: () => $('#dev-more').click() });
  }
  popover($('#top-more'), `<div class="launch-menu top-more-menu">${items.map((it, i) => `<button class="launch" data-i="${i}">${it.html}<span>${esc(it.label)}</span></button>`).join('')}</div>`, (pop, close) => {
    iconize(pop);
    pop.addEventListener('click', (e) => { const b = e.target.closest('[data-i]'); if (b) { close(); items[Number(b.dataset.i)].run(); } });
  });
}
function initPreview() {
  const more = $('#top-more');
  more.title = WB_RU ? 'Ещё' : wbLabel('More');
  more.addEventListener('click', openTopMore);
  new ResizeObserver(queueFitTopbar).observe($('#topbar'));
  new MutationObserver(queueFitTopbar).observe($('#topbar'), { childList: true, subtree: true, characterData: true });
  $('#dev-open').addEventListener('click', () => { if (S.devServer) wb.toHost({ type: 'preview', url: S.devServer }); });
  $('#dev-more').addEventListener('click', () => {
    const f = $('#preview-form');
    f.hidden = !f.hidden;
    if (!f.hidden) { if (!$('#preview-url').value) $('#preview-url').value = S.devServer || ''; $('#preview-url').focus(); }
    renderDevSite();
  });
  $('#preview-url').placeholder = 'http://localhost:3000';
  $('#preview-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    let url = $('#preview-url').value.trim();
    if (/^(localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0)(:\d+)?(\/.*)?$/i.test(url)) url = 'http://' + url;
    if (/^:\d+/.test(url)) url = 'http://localhost' + url;
    if (!/^https?:\/\/\S+$/i.test(url)) return toast(wbLabel('Enter an http(s) URL, e.g. http://localhost:3000'));
    $('#preview-url').value = url;
    if (S.project) wb.setPreviewUrl(url).catch(() => {});
    wb.toHost({ type: 'preview', url });
    S.devServer = url;
    $('#preview-form').hidden = true;
    renderDevSite();
  });
}

function onHostCommand(msg) {
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'theme') applySpace(msg.space);
  if (msg.type === 'init') {
    if (msg.space) applySpace(msg.space);
    if (S.initReceived) return;
    S.initReceived = true;
    if (!S.project && typeof msg.project === 'string') openRecent(msg.project);
  }
  if (msg.type === 'pick-project') pickProject();
  if (msg.type === 'mcp') mcpCommand(msg);
  // Mission Control: "Open terminal" on an agent node, and the live counts for the topbar chip.
  if (msg.type === 'focus-term') {
    const t = S.terms.find((x) => x.id === String(msg.id));
    if (t) {
      $('#term-area').classList.remove('collapsed');
      if (typeof reposShow === 'function') reposShow(t); else activateTerm(t);
      // From Mission Control's "Context Insights".
      if (msg.panel === 'insights' && typeof openPanel === 'function') { CI.termId = t.id; openPanel('insights'); }
      // Mission Control's «Сжать»: Claude Code's own /compact, typed into its terminal.
      if (msg.panel === 'compact' && t.kind === 'claude' && !t.exited) {
        wb.ptyWrite(t.id, '\x1b[200~/compact\x1b[201~');
        setTimeout(() => wb.ptyWrite(t.id, '\r'), 120);
      }
    }
  }
  if (msg.type === 'mission' && typeof missionChip === 'function') missionChip(msg);
  if (msg.type === 'mission' && typeof insightsUsage === 'function') insightsUsage(msg.usage);
  if (msg.type === 'mission') noteClaudeSessions(msg.usage);
  if (typeof proHostCommand === 'function') proHostCommand(msg); // Workbench Pro: new-hub, customize, safe-mode
  if (typeof studioHostCommand === 'function') studioHostCommand(msg); // Studio (studio.js), when it's on
}

// ---------------------------------------------------------------- keyboard + focus zones

function initKeys() {
  // Tell main which part has focus, so editor/terminal keys aren't eaten by browser menu shortcuts.
  let zone = '';
  const report = () => {
    const a = document.activeElement;
    const z = a?.closest?.('#editor-host') ? 'editor' : a?.closest?.('#term-host') ? 'terminal' : 'other';
    if (z !== zone) { zone = z; wb.focusZone(z); }
  };
  document.addEventListener('focusin', report);
  document.addEventListener('focusout', () => setTimeout(report, 0));
  document.addEventListener('keydown', (e) => {
    const mod = IS_MAC ? e.metaKey : e.ctrlKey;
    if (mod && !e.altKey && e.key.toLowerCase() === 's' && !e.target.closest?.('#editor-host')) {
      if (S.activeTab?.model && zone !== 'terminal') { e.preventDefault(); saveActive(); }
    }
    if (e.key === 'Escape' && !$('#popover').hidden) $('#popover').hidden = true;
  });
  window.addEventListener('focus', () => refreshInfo());
  window.addEventListener('beforeunload', () => { /* terminals survive reloads; main re-attaches them */ });
}

// ---------------------------------------------------------------- boot

async function boot() {
  document.body.classList.add(IS_MAC ? 'plat-mac' : 'plat-other');
  iconize();
  $('.welcome-card .logo').innerHTML = icon('code', 28);
  if (!IS_MAC) for (const k of document.querySelectorAll('kbd')) if (k.textContent === '⌘') k.textContent = 'Ctrl';
  $('#open-folder').addEventListener('click', pickProject);
  $('#project-btn').addEventListener('click', () => projectMenu());
  initTree();
  initTerminals();
  initGrips();
  initPreview();
  initKeys();
  wb.onFsChange(onFsChange);
  wb.onHostCommand(onHostCommand);
  if (typeof proBoot === 'function') await proBoot(); // Workbench Pro: customizations, panels, vault, hubs
  loadMonaco();

  const info = await refreshInfo();
  if (info?.project) await setProject(info.project, { reattach: true }); // page reload: project and terminals are still alive
  else renderWelcome();
  // Studio (studio.js): only when Meridian has it on.
  if (typeof studioBoot === 'function') await studioBoot().catch((err) => console.error(err));
  wb.toHost({ type: 'ready' });
}

// After every script has loaded (workbench-pro.js comes after this file).
document.addEventListener('DOMContentLoaded', () => boot());
