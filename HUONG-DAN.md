# Đưa trang "Phân bổ thời gian thủ thuật mắt" lên Cloudflare

Bản này chạy trên Cloudflare (gói miễn phí). Người dùng **không cần tài khoản Claude**. Dữ liệu chung (lịch, chấm công, phòng khám, giờ bận) lưu trong cơ sở dữ liệu D1 của anh. AI đọc ảnh dùng **API key Anthropic của anh**. Nếu chưa gắn key, trang vẫn chạy với 3 cách miễn phí: đọc ảnh trên máy, dán chữ, chọn tay.

## Cần chuẩn bị

- Một tài khoản Cloudflare (miễn phí): https://dash.cloudflare.com/sign-up
- Một máy tính đã cài Node.js 20 trở lên: https://nodejs.org
- (Tuỳ chọn) API key Anthropic: https://console.anthropic.com. Nạp ít credit và **đặt giới hạn chi tiêu tháng** trong mục Billing/Limits.

## Lần đầu (khoảng 15 phút)

Mở Terminal (macOS) hoặc PowerShell (Windows) trong thư mục `cloudflare`, rồi chạy lần lượt:

Cơ sở dữ liệu `phanbo` đã được tạo sẵn trên tài khoản Cloudflare của anh, có đủ bảng, và mã của nó đã điền sẵn trong `wrangler.jsonc`. Anh chỉ cần chạy:

```bash
npm install
npx wrangler login                          # mở trình duyệt để đăng nhập Cloudflare
npx wrangler secret put PIN_QUAN_TRI        # mã của quản trị: sửa được tất cả, kể cả Cài đặt
npx wrangler secret put PIN_QUET            # mã điều dưỡng quét: lịch ca, phòng khám
npx wrangler secret put PIN_BAC_SI          # mã bác sĩ: giờ bận, đi mổ
npx wrangler secret put PIN_TRUONG          # mã điều dưỡng trưởng: chấm công
npx wrangler secret put ANTHROPIC_API_KEY   # dán API key Claude (bỏ qua nếu chưa dùng AI)
npx wrangler secret put GEMINI_API_KEY      # (tuỳ chọn) key Gemini dự phòng, dùng khi Claude không có key hoặc hết hạn mức
npm run deploy
```

Lưu ý: lệnh `secret put` đầu tiên có thể hỏi tạo worker mới, anh chọn **Yes**.

Lệnh `deploy` in ra địa chỉ trang, dạng `https://phan-bo-thu-thuat-mat.<tên-của-anh>.workers.dev`.

Gửi link theo từng nhóm. Link đầy đủ cũng có trong tab Cài đặt của trang.

- Bác sĩ: `…workers.dev/#bacsi`
- Điều dưỡng (quét, phân bổ): `…workers.dev/#dieuduong`
- Điều dưỡng trưởng (chấm công): `…workers.dev/#truong`

Lần đầu mở trang, mỗi máy được hỏi mã PIN một lần, rồi máy tự nhớ. Mã của nhóm nào thì trang chỉ mở giao diện của nhóm đó, và máy chủ chỉ cho lưu phần dữ liệu của nhóm đó (ai cũng xem được lịch chung). Nút «Đổi mã PIN» cạnh chữ trạng thái để đổi sang nhóm khác.

Không làm bằng dòng lệnh thì vào Cloudflare: Workers & Pages → phan-bo-thu-thuat-mat → Settings → Variables and Secrets → Add, chọn loại **Secret**, đặt tên đúng như trên (PIN_QUAN_TRI, PIN_QUET, PIN_BAC_SI, PIN_TRUONG).

## Nên làm thêm: khoá trang bằng email (Cloudflare Access)

Trang có tên và mã bệnh nhân, nên chỉ nhân viên mới được mở. Mã PIN chỉ là lớp bảo vệ cơ bản. Cloudflare Access miễn phí đến 50 người:

1. Vào dashboard Cloudflare, chọn **Zero Trust** → **Access** → **Applications** → **Add an application** → **Self-hosted**.
2. Ở mục Domain, chọn địa chỉ `phan-bo-thu-thuat-mat.<tên-của-anh>.workers.dev`.
3. Thêm một Policy dạng **Allow**, điều kiện **Emails**, rồi liệt kê email của bác sĩ và điều dưỡng (hoặc dùng **Emails ending in** với đuôi email của bệnh viện).
4. Lưu lại. Từ đó, người mở trang nhập email và nhận mã một lần qua email.

## Về Gemini dự phòng

Máy chủ dùng Claude trước, rồi đến Gemini; bên nào có key thì dùng. Khi Claude không có key, hết hạn mức hoặc lỗi, máy chủ tự chuyển sang Gemini (model đặt ở `GEMINI_MODEL` trong `wrangler.jsonc`). Lưu ý: với gói Gemini miễn phí, Google có thể dùng dữ liệu gửi lên để cải thiện sản phẩm, mà ảnh tờ chỉ định có tên bệnh nhân. Gói trả phí của Gemini thì không như vậy. Đặt key bằng lệnh `secret put` ở trên, không gửi key qua chat hay email.

## Chuyển dữ liệu từ bản trên Claude

Danh mục, máy và danh sách bác sĩ đã có sẵn giống bản cũ. Nếu anh đã sửa gì trong tab Cài đặt, hãy sửa lại một lần.

Để chuyển chấm công của tháng đang dùng:

1. Bên bản Claude, vào tab Điều dưỡng trưởng và bấm **Sao chép bảng**.
2. Bên bản Cloudflare, mở **Cách miễn phí khi AI hết lượt**, dán vào ô **Dán bảng từ Excel**, bấm **Xem trước**, rồi bấm **Điền**.

## Cập nhật sau này

Có 2 cách:

- **Tự động qua GitHub (khuyên dùng):** đưa thư mục này lên một kho GitHub riêng tư, rồi trong Cloudflare vào **Workers & Pages** → chọn worker → **Settings** → **Builds** → **Connect** với kho đó. Từ đó, mỗi lần mã mới được đẩy lên GitHub, Cloudflare tự cập nhật trang.
- **Bằng tay:** thay file trong thư mục `public/` rồi chạy lại `npm run deploy`.

Dữ liệu trong D1 vẫn giữ nguyên khi cập nhật.

## Chi phí (ước tính, kiểm tra lại giá hiện hành)

- **Cloudflare gói miễn phí:** khoảng 100.000 lượt gọi máy chủ mỗi ngày. Mỗi máy đang mở trang gọi khoảng 720 lần/giờ để đồng bộ, và gọi ít hơn khi để trang ở tab nền. 6 máy mở cả ngày vẫn nằm trong giới hạn. Nếu vượt, gói Workers Paid khoảng 5 USD/tháng.
- **AI đọc ảnh:** tính theo lượt dùng vào API key của anh, mặc định dùng model `claude-opus-5-5`. Mỗi lần đọc một tờ chỉ định tốn cỡ vài cent USD. Xem chi tiêu ở console.anthropic.com. Muốn rẻ hơn thì đổi `AI_MODEL` trong `wrangler.jsonc` sang `claude-haiku-5-5` rồi deploy lại.

## Khi có trục trặc

| Trang báo | Cách xử lý |
|---|---|
| "Mất kết nối máy chủ" | Kiểm tra mạng. Trang tự thử lại sau vài giây. |
| "Chưa nhập đúng mã PIN" | Tải lại trang và nhập mã PIN đúng. |
| "Máy chủ chưa gắn API key" | Chạy `npx wrangler secret put ANTHROPIC_API_KEY`. |
| AI báo "Đọc quá nhiều lần" | Hết hạn mức của key. Nạp thêm credit, hoặc dùng cách miễn phí. |

Xem nhật ký máy chủ: `npx wrangler tail`.
