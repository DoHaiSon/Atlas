# Atlas ngữ nghĩa của một hồ sơ GitHub

Thay thế `lens-worlds-spec.md` (giữ lại làm lưu trữ). Chưa đặt tên ứng dụng. Giữ bản đồ sao làm **lớp ngữ nghĩa** dùng chung cho nhiều thế giới 3D có nhân vật tương tác (mục 10).

## 1. Vì sao lấy ngữ nghĩa làm nền

Các thế giới địa tầng, vòng cây, khí hậu, bản nhạc vẽ lại **đồ thị hoạt động theo thời gian**, thứ GitHub đã có. Bản đồ sao là thế giới duy nhất cho thấy **cấu trúc ngữ nghĩa**: người này làm những loại việc gì, repo nào gần nhau, chỗ nào đã tắt. GitHub không cho xem điều đó.

Giá trị chính: nhìn một hồ sơ **chưa từng gặp** và trong vài giây biết "người này làm gì". Dùng cho ba nhóm:
1. Người xem hồ sơ của người khác (tuyển dụng, tìm cộng tác, sinh viên khám phá).
2. Chủ hồ sơ tự soi: repo trùng ý, cụm bị bỏ rơi.
3. So hai hồ sơ: phần chung và phần khác nhau.

## 2. Nguyên tắc

1. **Bằng chứng trước, nhãn sau.** Mỗi chòm sao hiện các từ khóa và repo làm nên nó. Nhãn tự đặt luôn kèm độ tin cậy. Không chắc thì ghi "chưa rõ", không đoán.
2. Mọi thứ chạy trong trình duyệt. Không có backend, không đăng nhập, không phụ thuộc AI lúc chạy.
3. Mỗi thuộc tính hiển thị mã hóa một trường dữ liệu (bảng ở mục 5).
4. Người xem có thể đổi tên chòm sao, tên chỉ lưu cục bộ.
5. Mọi quy tắc phân loại là dữ liệu tĩnh (file JSON), sửa không cần đổi mã.

## 3. Kỹ thuật: biết repo lạ dùng để làm gì mà không cần backend

### 3.1 Nguồn dữ liệu, tất cả gọi thẳng từ trình duyệt

| Bước | Nguồn | Tình trạng kiểm chứng |
|---|---|---|
| A. Danh sách repo (mô tả, ngôn ngữ, fork, ngày) | REST `GET /users/{u}/repos?per_page=100`, 1 yêu cầu cho 100 repo | CORS mở và hạn mức 60 mỗi giờ mỗi IP đã kiểm bằng header thật. Trường `topics` có trong phản hồi theo tài liệu, **chưa kiểm** vì hạn mức máy kiểm thử đã hết |
| B. README | `raw.githubusercontent.com/{u}/{r}/HEAD/README.md` | Đã kiểm: trả 200, `access-control-allow-origin: *`, `cache-control: max-age=300`, và **không tính vào hạn mức API** |
| C. Danh sách file | jsDelivr `data.jsdelivr.com/v1/packages/gh/{u}/{r}@{nhánh}?structure=flat` | Tài liệu nói miễn phí, không giới hạn, lỗi 403 với repo trên 50 MB. **CORS chưa kiểm** |
| D. Thư viện phụ thuộc | raw: `package.json`, `requirements.txt`, `pyproject.toml`, `go.mod`, `Cargo.toml` | Cùng cơ chế với B |
| E. Embedding câu | Transformers.js chạy `all-MiniLM-L6-v2` (384 chiều) bằng WASM, có thể WebGPU, lưu cache trình duyệt | Đã xác nhận chạy được trong trình duyệt. **Kích thước tải xuống và tốc độ chưa đo** |

Hạn mức: một hồ sơ 30 repo cần khoảng 1 yêu cầu API (bước A). Phần còn lại không tính vào 60 mỗi giờ.

### 3.2 Đặc trưng và gom cụm

- Văn bản mỗi repo: tên tách từ (hai lần), mô tả (hai lần), topics, ngôn ngữ, 1.800 ký tự đầu của README sau khi bỏ khối mã, huy hiệu, liên kết. Bỏ stopword tiếng Anh và một danh sách từ vô nghĩa (`github`, `install`, `license`...).
- Độ giống: TF-IDF cosine (đã thử). Tùy chọn trộn với embedding và Jaccard của tập thư viện phụ thuộc.
- Gom cụm: agglomerative, liên kết trung bình, khoảng cách cosine. Chọn số cụm `k` từ 3 đến `min(9, n/3)` theo silhouette. Gộp cụm dưới 2 repo.
- Tên cụm: 6 từ có trọng số trung bình trong cụm vượt trọng số toàn hồ sơ nhiều nhất.
- Vị trí: bố cục lực từ ma trận độ giống, hạt giống cố định, để cùng một hồ sơ luôn ra cùng bố cục.

### 3.3 Loại repo (mục đích, khác với chủ đề)

Chủ đề là "về cái gì". **Loại** là "để làm gì". Phân loại bằng quy tắc trên mô tả, README, cây file:

| Loại | Dấu hiệu |
|---|---|
| Mã đi kèm bài báo | Mô tả dạng `Code for "…"`, có hội nghị hoặc tạp chí kèm năm |
| Cài đặt chính thức | "Official implementation", "PyTorch implementation of" |
| Cài đặt để học | "from scratch", "nano", "mini", "tutorial", "zero to hero" |
| Công cụ dòng lệnh | `bin/`, `setup.py` có `entry_points`, README có "usage" |
| Thư viện | `pyproject.toml`, `package.json` có `main` |
| Ứng dụng web | `index.html`, workflow Pages |
| Cào dữ liệu theo lịch | Tên `scrape-*`, workflow `cron`, nhiều commit bot |
| Bộ dữ liệu | Nhiều file `.csv` `.json` `.parquet`, README có "dataset" |
| Mẫu | Thư mục `template`, `.tex`, `cookiecutter` |
| Sổ tay thí nghiệm | Phần lớn là `.ipynb` |
| Plugin | Tên có tiền tố của dự án khác (`datasette-*`, `llm-*`) |
| Fork hoặc bản sao | `fork: true` |
| Hồ sơ cá nhân | Tên repo trùng tên người dùng |

Danh sách này là điểm khởi đầu. Agent mở rộng thành khoảng 30 loại, mỗi loại là một quy tắc trong JSON.

## 4. Kết quả thử nghiệm (số liệu thật)

Quy trình đã chạy thử với văn bản lấy từ trang công khai: danh sách repo, README qua `raw`, TF-IDF và gom cụm. Chưa dùng embedding vì máy thử không tải được mô hình.

| Hồ sơ | Số repo | k chọn | Silhouette | Ghi chú |
|---|---|---|---|---|
| DoHaiSon | 26 | 3 | 0,201 | ARI so với phân loại tay: 0,52 |
| karpathy (hồ sơ lạ) | 53, có README 39 | 6 | 0,075 | cụm dễ đọc |
| simonw (hồ sơ lạ) | 60, có README 59 | 6 | 0,087 | cụm dễ đọc |

Cụm của hồ sơ lạ, tên là 6 từ khóa đầu (chỉ chạy từ văn bản):

- **karpathy.** 19 repo: `gpt, model, pytorch, training, models, nanogpt` (nanochat, micrograd, nanoGPT, llm.c, makemore...). 11 repo: `papers, scripts, academic, discovery, sanity` (arxiv-sanity-lite, scholaroctopus...). 10 repo: `llm, agents, llms, environments` (autoresearch, llm-council, rendergit...). 6 repo: `javascript, networks, neural, deep` (convnetjs, reinforcejs, tsnejs...). 5 repo: `matlab, svm, forest` (svmjs, Random-Forest-Matlab...).
- **simonw.** 34 repo: `datasette, plugin, llm, models`. 11 repo: `scrape, scraping, outages, history, tracking, changes` (scrape-pge-outages, scrape-fema-shelters...). 6 repo: `pyodide, webassembly, wheel`. 4 repo: `inaturalist, atom, feed`. 2 repo: `usgs, scraper, geojson`.

**Kết luận:** hồ sơ lạ ra các nhóm đọc được và đúng ý chính. Chất lượng thấp với DoHaiSon: cụm vô tuyến và cụm blockchain bị gộp vì từ vựng chung (`estimation`, `systems`...). Cụm nhiễu còn có tên người (`nguyen`) và từ viết tắt (`tran`).

### Bài học cho agent

1. Cần embedding để tách chủ đề có từ vựng chồng nhau. Cần thử mô hình đa ngôn ngữ cho README tiếng Việt.
2. Lọc tên riêng, họ tên tác giả, từ trong tên người dùng khỏi từ khóa.
3. Repo không có README (14 trên 53 của karpathy) dựa vào tên và mô tả, và phải giảm độ tin cậy.
4. Phép phân loại loại repo (mục 3.3) là phần cho nhãn "để làm gì" đáng tin hơn cụm chủ đề.

## 5. Mã hóa trên bản đồ

| Thuộc tính | Dữ liệu |
|---|---|
| Vị trí | Độ giống ngữ nghĩa (gần nhau là liên quan) |
| Chòm sao | Cụm, tên từ từ khóa, kèm độ tin cậy |
| Kích thước sao | log(1 + số commit) nếu có, không có thì log(kích thước repo) |
| Độ sáng | Độ gần đây của commit cuối |
| Hình dạng | Loại repo (mục 3.3): tròn là công cụ hoặc ứng dụng, vuông là mã bài báo, thoi là mẫu hoặc tài liệu, vòng là bộ dữ liệu, tam giác là cài đặt để học |
| Màu | Ngôn ngữ chính |
| Đường nối | Chung thư viện phụ thuộc (không phải đồng thời gian) |
| Vệ tinh | Agent đã đóng góp, ghi "ít nhất N" |
| Sao mờ nhạt có dấu hỏi | Chưa đủ bằng chứng để xếp cụm |

## 6. Tính năng, theo thứ tự giá trị

1. **Câu tóm tắt tự sinh bằng mẫu**, không dùng AI: "19 repo về cài đặt GPT nhỏ, 11 về công cụ đọc paper, 10 về thử nghiệm LLM agent…".
2. Trỏ vào chòm sao thấy từ khóa, các repo, và vì sao chúng ở cùng nhau.
3. Hình dạng sao theo loại repo.
4. **So hai hồ sơ**: `#a=karpathy&b=simonw` hiện chòm chung và chòm riêng.
5. Tìm trùng lặp trong hồ sơ của chính mình (hai repo giống nhau trên ngưỡng).
6. Tìm theo ý nghĩa trong một hồ sơ hoặc tổ chức: "repo nào lo phần thanh toán?".
7. Thanh thời gian làm sao mọc dần (tùy chọn).
8. Chia sẻ `#u=karpathy`. Hash chỉ mang tên người dùng.

## 7. Giới hạn trung thực

- Hạn mức 60 yêu cầu mỗi giờ mỗi IP chỉ ảnh hưởng bước A, nhưng IP dùng chung (trường, văn phòng) có thể hết sớm.
- Repo riêng cần token (cùng ba chế độ vào như đã bàn).
- Hồ sơ trên 200 repo: lấy mẫu theo gần đây và sao.
- Bỏ fork mặc định, có công tắc.
- Độ chính xác không tuyệt đối. Giao diện phải nói rõ "suy từ văn bản".
- Phụ thuộc bên thứ ba lúc chạy: GitHub REST, `raw.githubusercontent.com`, jsDelivr, nguồn mô hình cho Transformers.js. Phải có dự phòng và tắt tính năng khi nguồn hỏng.

## 8. Tiêu chí nghiệm thu

1. Năm hồ sơ chuẩn (DoHaiSon, karpathy, simonw và hai hồ sơ khác ngôn ngữ) có bộ nhãn tay. ARI từ 0,5 trở lên với embedding.
2. Với mỗi cụm, các từ khóa tên cụm xuất hiện trong ít nhất 60% văn bản của repo thuộc cụm.
3. Hồ sơ 30 repo hiện bản đồ lần đầu dưới 15 giây trên điện thoại tầm trung.
4. Không có yêu cầu mạng tới máy chủ ngoài danh sách ở mục 3.1. Không token nào rời trình duyệt.
5. Trước khi dựng giao diện, có phác thảo tĩnh đúng số liệu cho cả ba hồ sơ lạ và được duyệt.

## 9. Việc cần kiểm chứng trước

1. Trường `topics` trong phản hồi `repos` của REST.
2. CORS của `data.jsdelivr.com`.
3. Kích thước tải xuống, thời gian nạp và tốc độ của `all-MiniLM-L6-v2` (và mô hình đa ngôn ngữ) trên điện thoại.
4. Chất lượng gom cụm có embedding so với TF-IDF trên năm hồ sơ chuẩn.

## 10. Đa thế giới và nhân vật 3D trên nền ngữ nghĩa

Các thế giới cũ bị chê vì chỉ vẽ lại số liệu hoạt động. Cách sửa không phải bỏ đa thế giới hay nhân vật, mà là cho mọi thế giới dùng **cùng một lớp ngữ nghĩa** (mục 3 đến 5) làm nội dung, rồi mỗi thế giới là một cách bố trí không gian khác với phong cách nghệ thuật riêng. Thêm một thế giới mới chỉ tốn bố cục và nghệ thuật, không tốn phân tích mới.

### 10.1 Lớp ngữ nghĩa chung (đầu vào của mọi thế giới)

`atlas.json` gồm: cụm chủ đề và tên, loại repo, ma trận độ giống, tập thư viện phụ thuộc, repo cầu nối (gần hai cụm cùng lúc), tỉ trọng cụm theo năm (dòng chảy chủ đề), độ gần đây, và phát hiện kèm bằng chứng.

Ví dụ phát hiện **không có trên GitHub**, tính từ dữ liệu thật của DoHaiSon:
- Dòng chảy chủ đề: vô tuyến chiếm 100% commit 2019–2020 và 188 trên 247 commit năm 2023, blockchain nổi hai đợt (2021: 55, 2024: 58), rồi 2026 có 532 trên 544 commit thuộc nhóm công cụ web.
- Repo cầu nối: `SDR_NC` nằm giữa cụm vô tuyến (độ giống 0,31) và cụm blockchain (0,29).
- Nhóm lạ: cụm đã tắt từ 2026-06 là cụm vô tuyến.

### 10.2 Quy tắc ý nghĩa cho mỗi thế giới

Một thế giới chỉ được giữ khi: (a) trả lời được một câu hỏi mà giao diện GitHub không trả lời, (b) dùng ít nhất ba trường của lớp ngữ nghĩa (cụm, loại, cầu nối, phụ thuộc, dòng chảy), (c) nhân vật có hành động thay đổi thứ người xem biết.

### 10.3 Nhân vật: năm động từ chung

| Động từ | Tác dụng | Dữ liệu |
|---|---|---|
| Đọc | Mở bằng chứng của một vật thể: README, từ khóa, vì sao nằm trong nhóm này | README, TF-IDF |
| Lần theo | Đi theo một sợi nối tới repo liên quan (cùng chủ đề, cùng thư viện) | độ giống, phụ thuộc |
| So sánh | Cầm hai repo đặt cạnh nhau, thấy phần chung và khác | từ khóa, thư viện |
| Gom lại | Kéo repo sang nhóm khác hoặc đổi tên nhóm (lưu cục bộ) | chỉnh tay |
| Ghi sổ | Ghi một phát hiện vào sổ tay | findings |

Nhiệm vụ tự sinh từ phát hiện: "tìm repo cầu nối", "tìm nhóm đã tắt", "tìm ba repo giống nhau nhất", "tìm bước ngoặt trong dòng chảy chủ đề". Nhân vật điều khiển bằng WASD hoặc bấm để đi, như bản Archipelago. Không có nhân vật nào đi lang thang vô nghĩa.

### 10.4 Danh mục thế giới ngữ nghĩa

| Thế giới | Bố cục không gian | Nhân vật và động từ nổi bật | Nghệ thuật |
|---|---|---|---|
| Đài thiên văn | Chòm sao = cụm, vị trí = độ giống | Nhà thiên văn: ngắm, nối sao | Khắc in, nền xanh đen |
| Thư viện | Kệ = cụm, sách = repo, gáy theo ngôn ngữ, độ dày theo commit, bìa theo loại, bụi theo độ lâu không đụng | Thủ thư: đọc, mượn hai cuốn để so sánh, xếp lại | Nội thất ấm, minh họa kiểu hoạt hình |
| Quy hoạch | Khu theo **loại** (campus = mã bài báo, nhà máy = công cụ, trung tâm = ứng dụng web, kho = bộ dữ liệu, bảo tàng = repo ngủ đông), đường = độ giống, cầu = repo cầu nối | Quy hoạch viên: lái xe theo tuyến, ghé thăm | Low-poly isometric |
| Dòng sông chủ đề | Trục thời gian, mỗi nhánh sông là một cụm, bề rộng = tỉ trọng, chỗ rẽ nhánh = bước ngoặt | Người chèo thuyền: chèo ngược dòng, đọc bước ngoặt | Màu nước, tranh cuộn |
| Mạng rễ | Nấm = repo, sợi rễ = thư viện dùng chung, cụm rễ = nhóm phụ thuộc | Người hái nấm: lần theo rễ, tìm thư viện trung tâm | Rừng phát quang sinh học |
| Hang động | Hang = cụm, đường hầm = repo cầu nối, đá nhũ = độ gần đây | Người thám hiểm: soi đèn, lần hầm | Hang tối, ánh đèn |

Các thế giới thuần thời gian trong `lens-worlds-spec.md` (địa tầng, vòng cây, khí hậu, bản nhạc) bị bỏ. Phần thời gian còn lại chỉ xuất hiện khi gắn với chủ đề, tức dòng sông chủ đề.

### 10.5 Thứ tự làm

1. Lớp ngữ nghĩa và các bài thử (mục 8 và 9).
2. Đài thiên văn dạng 3D tối giản, nhân vật với năm động từ.
3. Thư viện và Quy hoạch (khai thác loại repo và cầu nối).
4. Dòng sông chủ đề, Mạng rễ, Hang động.
5. Bộ chọn thế giới ngẫu nhiên mỗi lần mở, sổ tay phát hiện, chia sẻ qua hash.
