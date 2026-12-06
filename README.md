# Mirona English Pre-starter

Ứng dụng học tiếng Anh độc lập. Student Portal dùng Tên và Lớp cho Basic Practice, Trusted Device cho dữ liệu trường. Teacher và Admin có cổng riêng tại `management.html`. Frontend dùng React, TypeScript và Vite. Supabase Auth, PostgreSQL/RLS, RPC, Storage và Edge Functions xử lý quyền, nội dung và kết quả. Module video lưu metadata trong Supabase và chuyển video vào Google Drive riêng.

## Cấu trúc

```text
frontend/                    Vite, entry Student/Staff, nội dung, audio, engine, lab và kiểm thử
backend/supabase/
  migrations/                001–021 theo thứ tự timestamp
  functions/                 mirona-auth và mirona-video
  local/                     bootstrap, dữ liệu tổng hợp, import review và OAuth Drive
  tests/                     PostgreSQL, Edge, HTTP và trình duyệt
  config.toml                Supabase Local tách biệt
.github/workflows/           kiểm tra và đóng gói Pages
package.json                 một bộ dependency và một node_modules
```

## Chạy local trên Windows

Cần Node.js 22 trở lên và WSL2 Ubuntu 24.04 x64 chạy chế độ NAT. Script kiểm tra Docker rồi dùng Supabase native WSL2 đã được ghim phiên bản để giữ cấu hình loopback. Tên nội bộ của stack local giữ nguyên để các lần khởi động dùng lại cùng DB. Edge Functions được khởi động cùng backend.

```powershell
Set-Location 'D:/Downloads/mirona-english-v2'
npm ci
npm run dev:backend
npm run backend:seed
npm run backend:review
npm run dev
```

Student dùng `http://127.0.0.1:4282/`, Teacher dùng `/auth.html#teacher`, Admin dùng `/auth.html#admin`. API, PostgreSQL, Studio và Mailpit lần lượt dùng cổng 45431, 45432, 45433 và 45434. `npm run backend:status` xem trạng thái. `npm run backend:stop` dừng riêng backend và giữ dữ liệu. `npm run dev:frontend` chỉ khởi động Vite, `npm run dev:backend` chỉ khởi động backend và áp dụng migration còn thiếu. `backend:seed` và `backend:review` phục vụ trường tổng hợp. Thông tin đăng nhập tổng hợp được tạo mới trong `.local/local-fixture.json`. Frontend chỉ đọc public config do script tạo tại `frontend/auth-config.json`.

Để xem giao diện Student và staff dùng trên Pages với dữ liệu kiểm thử local, dừng Vite đang chạy rồi dùng `npm run dev:release-preview` trên cùng cổng. Mở `auth.html#admin` hoặc `auth.html#teacher` để vào cổng staff. Explore lấy catalog và ảnh đã duyệt theo phiên bản trong Storage. Dùng `npm run dev:frontend` và mở `management-lab.html` nếu cần kiểm tra giao diện quản trị mô phỏng.

## Cơ sở dữ liệu và môi trường

- Chuỗi 001–010 giữ nguyên các migration V2, theo thứ tự timestamp. Migration 011 bỏ RPC cấp và đổi hai mã cũ, đồng thời yêu cầu Trusted Device cho quyền học viên. Foundation 001 tạo schema riêng, 002–004 thiết lập danh tính, grant, quy trình, Storage và assessment, 005–008 thêm Beta, Student Portal, practice local và 120 ngày, 009–010 thêm video và lịch sử đồng ý. Các bản giữ nguyên nội dung và timestamp. Chỉ dùng các schema Supabase sẵn có như Auth và Storage làm phụ thuộc nền. Local marker dùng migration bổ sung tại `.local/supabase/migrations` do script tạo. Test SQL dùng shim riêng.
- Với DB V2 đã có dữ liệu, sao lưu và so sánh lịch sử theo timestamp trước khi cập nhật. Dùng migration còn thiếu và giữ marker hiện tại. Nếu DB được cài thủ công, đối chiếu schema/hash trên bản sao trước khi đồng bộ lịch sử. Xem xét riêng cho staging/production và giữ nguyên dữ liệu.

### Hosted Pre-starter sau khi được phê duyệt

- GitHub repository: `https://github.com/halleydth554/mirona_english_prestarter`.
- Pages: `https://halleydth554.github.io/mirona_english_prestarter/`.
- Supabase project ref: `kwhtwflomsrucznsfllg`. API: `https://kwhtwflomsrucznsfllg.supabase.co`.

1. Xác minh project mới và lịch sử migration của nó sau khi có quyền. Dừng để đối chiếu schema nếu project đã có bảng ứng dụng hoặc migration riêng. Với Supabase CLI 3.5.0, chạy:

```powershell
$mironaCli = '/mnt/d/Downloads/mirona-english-v2/.local/linux-cli/package/bin/supabase'
$mironaBackend = '/mnt/d/Downloads/mirona-english-v2/backend'
wsl -d Ubuntu-24.04 --exec $mironaCli login --no-browser
```

M? URL ??ng nh?p m? CLI in ra. Sau khi x?c th?c th?nh c?ng v? ???c duy?t k?t n?i hosted, ti?p t?c trong c?ng c?a s? PowerShell.

```powershell
wsl -d Ubuntu-24.04 --exec $mironaCli --workdir $mironaBackend link --project-ref kwhtwflomsrucznsfllg
wsl -d Ubuntu-24.04 --exec $mironaCli --workdir $mironaBackend migration list --remote=kwhtwflomsrucznsfllg
wsl -d Ubuntu-24.04 --exec $mironaCli --workdir $mironaBackend db push --remote=kwhtwflomsrucznsfllg --skip-vault --dry-run
wsl -d Ubuntu-24.04 --exec $mironaCli --workdir $mironaBackend db push --remote=kwhtwflomsrucznsfllg --skip-vault
```

2. Sau migration, xác minh marker trong SQL Editor. Nếu bảng marker còn trống, chạy một lần lệnh `insert into mirona_v2.environment(name) values ('staging');`. Giá trị `staging` giữ tên marker kỹ thuật hiện có cho hosted Pre-starter và các cổng phát hành hiện hành. Expose hai schema `mirona_api` và `mirona_v2` qua Data API. Migration 004 tạo ba bucket private và các Storage policy tương ứng.
3. Trong Auth Settings, tắt public signup, bật TOTP MFA và refresh-token rotation. Dùng Site URL `https://halleydth554.github.io/mirona_english_prestarter/` và thêm chính xác `https://halleydth554.github.io/mirona_english_prestarter/auth.html` vào Redirect URLs. Lời mời và đặt lại mật khẩu đi qua callback này.
4. Đặt các biến theo `backend/supabase/local/.env.example` trong Edge Function Secrets của đúng project. `MIRONA_WEB_ORIGIN` là `https://halleydth554.github.io`, còn `MIRONA_AUTH_CALLBACK` chứa đường dẫn đầy đủ. Điền `MIRONA_INVITE_DOMAINS` theo email trường. Runtime Supabase cấp các biến nội bộ. Dùng bí mật Drive riêng nếu đã được cấp. Triển khai functions bằng:

```powershell
wsl -d Ubuntu-24.04 --exec $mironaCli --workdir $mironaBackend functions deploy mirona-auth --project-ref kwhtwflomsrucznsfllg
wsl -d Ubuntu-24.04 --exec $mironaCli --workdir $mironaBackend functions deploy mirona-video --project-ref kwhtwflomsrucznsfllg
```

5. Tạo tổ chức và tài khoản Admin ban đầu bằng Auth Dashboard và quyền vận hành được cấp. Gắn đúng Auth user UUID vào profile, bật Admin, cấp role và grant theo phạm vi. Sau khi áp dụng migration 012 và đăng nhập AAL2, Admin có thể tạo lớp và phân công Teacher trong **My Class → Class management** với `roster:write`. Với `accounts:manage`, dùng **Connect an account** để tạo hồ sơ Teacher, gửi lời mời qua domain được duyệt hoặc tạo tài khoản học viên không có email. Xác minh roster trước khi bật **Public student practice** cho lớp có học viên đang ghi danh và tổ chức đã được duyệt catalog công khai. Script `backend/supabase/local/provision-beta-roster.sql` vẫn dùng được để chuẩn bị lớp G1 01 khi cần. Seed và nội dung review local dành cho môi trường thử.
   Migration 013 bổ sung danh sách Teacher của lớp đã chọn cùng thao tác thêm, đổi và gỡ phân công. Gỡ phân công kết thúc quyền của Teacher với lớp và giữ lịch sử.
6. Điền public publishable key của Pre-starter vào `backend/supabase/local/auth-config.example.json` khi tạo bản cấu hình triển khai. Đặt JSON công khai trong GitHub variable `MIRONA_HOSTED_AUTH_CONFIG`. Các khóa service-role, mật khẩu DB, access token và OAuth secrets nằm trong hệ thống quản lý bí mật. Frontend đối chiếu API, origin và marker. Bản dev dùng cấu hình loopback được tạo khi khởi động local.

## Video và Google Drive

Dùng OAuth client Desktop và Drive riêng cho Pre-starter theo từng môi trường. Local gọi `node backend/supabase/local/connect-video-drive.mjs 'C:\private\client_secret.json' 'drive-test@example.com'` sau khi bật Drive API và đặt test user. Script lưu refresh token vào `.local/supabase/functions/.env`. Sau khi restart backend, dùng **Admin → Settings → Video homework setup** để lưu thông báo và bấm **Verify private Google Drive**. Admin ghi sự đồng ý đã xác minh ở hồ sơ học viên trước khi Teacher publish bài. Mẫu secrets gồm `MIRONA_VIDEO_GOOGLE_CLIENT_ID`, `MIRONA_VIDEO_GOOGLE_CLIENT_SECRET`, `MIRONA_VIDEO_GOOGLE_REFRESH_TOKEN`, `MIRONA_VIDEO_OWNER_EMAIL` và tùy chọn `MIRONA_VIDEO_MAX_BYTES`.

`npm run test:local:video` kiểm tra mốc trước khi đặt OAuth bằng Supabase Local thật. Nghiệm thu Drive cần clip tổng hợp và kiểm tra tải, resume, phát, tải xuống và Trash. Dọn từng bài nộp tổng hợp bằng `node backend/supabase/local/video-test.mjs trash SUBMISSION_UUID` sau khi xác minh đúng bài nộp. Trình phát tải đủ clip vào trình duyệt trước khi phát.

Để dùng thư mục có sẵn, đặt `MIRONA_VIDEO_ROOT_FOLDER_ID` trong Edge Function Secrets của đúng project trên Dashboard. Nếu dùng CLI, chọn workdir không có mặc định local trong `[edge_runtime.secrets]`. OAuth client của trường cần truy cập được thư mục qua `drive.file`. Thư mục phải thuộc tài khoản Drive của trường, để riêng tư và cho phép tạo thư mục con. Khi Admin xác minh Drive, hệ thống tạo `Student Submissions` bên trong thư mục đã chọn.

## Kiểm thử và Pages

```powershell
npm run typecheck
npm run lint
npm test
npm run test:db
npm run test:local
npm run test:browser
npm run test:local:browser
npm run build
```

`test:db` dùng PostgreSQL 17 Windows với shim Auth/Storage. Lint dùng TypeScript với kiểm tra biến và tham số không dùng. Hai bộ browser dùng Chrome, có thể đặt `MIRONA_CHROME` để chỉ đường dẫn. Browser suite chung cần Vite đang chạy và dùng UI fixture riêng. `test:local:browser` cần backend đã seed và đã import review. Đặt `$env:MIRONA_V2_NO_SCREENSHOTS = '1'` để tắt ảnh khi chỉ chạy kiểm thử. Ảnh tùy chọn nằm trong docs local.

Pages build có `index.html`, `management.html`, `auth.html`, asset và giấy phép cần thiết. Tệp tương đối dùng được dưới `/mirona_english_prestarter/`; các URL hash có thể tải lại trực tiếp. Workflow tạo artifact từ `frontend/dist`. Sau khi được duyệt, chọn GitHub Actions làm nguồn Pages và đặt repository variable `MIRONA_HOSTED_AUTH_CONFIG` theo mẫu public JSON ở trên. Chạy workflow thủ công trên `main` với `publish=true` để xác minh cấu hình và triển khai. Workflow mặc định chỉ tạo artifact. Supabase và OAuth triển khai qua quy trình backend riêng.

## Phạm vi hiện tại

| Hạng mục | Trạng thái trong standalone |
| --- | --- |
| Student Portal, Tên + Lớp, Basic Practice | Luồng V2 hiện có. Tên + Lớp mở Explore công khai từ lớp được duyệt. |
| Trusted Device, Remember Me, 120 ngày, nhiều thiết bị | Backend kiểm tra hạn, thu hồi và ghi danh. Mỗi thiết bị dùng link riêng nhưng cùng UUID học viên. |
| Ghép thiết bị do phụ huynh tự quản lý | Chưa có màn hình tự cấp link. Phụ huynh có thể mở link do staff cấp. |
| Teacher, Admin và Student Results | Dùng `auth.html#teacher` hoặc `auth.html#admin` để kiểm tra cùng cổng staff trên local và Pages. Admin có lớp, học viên, giáo viên, giáo trình, danh mục câu hỏi và media, cùng nhật ký theo quyền. Teacher xem lớp được phân công, soạn bài và xuất báo cáo. Các màn quản trị mô phỏng vẫn mở từ `management.html` trong chế độ dev. |
| Assignment Builder, Question Bank CMS | Admin duyệt câu theo phiên bản bài đã phát hành. Teacher chọn câu từ Question Bank, xem trước và lưu bản nháp. Hosted chỉ cho giao bài chấm điểm sau khi trường qua nghiệm thu và người vận hành bật `beta_gate.assignments_enabled` cho đúng tổ chức. Học viên mở bài trên thiết bị đã kích hoạt, còn Teacher xem điểm trong **Student Results**. |
| Bài 1–5, Mixed Review, tutorial, audio, session và Rewards | Explore tương tác lấy nội dung và ảnh đã duyệt theo phiên bản từ Supabase. Bản review và challenge chấm điểm chạy trong local. Các nội dung review, fixture và lab ở ngoài bundle công khai. |
| Assessment | Máy chủ kiểm tra từng câu trả lời và lưu kết quả. Hosted yêu cầu đúng lớp, ghi danh hiện hành, Trusted Device và cổng phát hành của trường. |
| Video và Google Drive | Giữ recording, resumable upload, consent, review và xóa. Backend đã kiểm tra mốc trước OAuth. Nghiệm thu Drive cần kết nối tài khoản được cấp quyền. |

Hướng phát triển V2 tiếp theo dùng workspace standalone.

## Commit và push lần đầu sau khi được duyệt

```powershell
Set-Location 'D:/Downloads/mirona-english-v2'
git remote add origin https://github.com/halleydth554/mirona_english_prestarter.git
git push -u origin main
```

Nếu repository đã có commit, lấy và đối chiếu lịch sử trước khi push. Cấu hình GitHub Pages qua Actions sau khi kiểm tra repo và biến môi trường.
