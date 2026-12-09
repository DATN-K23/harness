# So sánh model nhỏ của OpenCode Go, có và không có `--poc` (wenwin, 01–03/12/2026)

Contest `2023-03-wenwin`, 5 finding valid có PoC: H01, M03, M04, M05, M07. Nhãn đúng của cả 5 là valid. Model gọi qua 9router (`ocg/…`).

Cấu hình mỗi run:
- Giới hạn 300k token, 60 step, 60 tool call, 8192 token output, 300 s cho mỗi lượt gọi.
- Khung test lấy từ dòng `config/contest-poc-harness.json` (`LotteryTest`, solc 0.8.19).
- Dữ liệu lưu ở Postgres tạm `127.0.0.1:5434`, không dùng DB trong `.env`.

Ô "lỗi mạng" nghĩa là run hết lượt retry vì kết nối 9router → OpenCode Go bị timeout hoặc reset. Run đó không ra verdict.

| Finding | glm-5.3-flash có PoC | glm không PoC | qwen3.8-flash có PoC | qwen không PoC | mimo-v2.6-flash có PoC | mimo không PoC |
|---|---|---|---|---|---|---|
| H01 | **valid** 88k | **valid** 68k | **valid** 293k | **valid** 266k | lỗi mạng 48k | **valid** 275k |
| M03 | unverified (tách claim) 11k | **valid** 134k | unverified 248k | lỗi mạng 0 | lỗi mạng 101k | **valid** 183k |
| M04 | unverified (PoC fail) 12k | **valid** 177k | unverified (PoC fail) 17k | unverified 241k | unverified (PoC fail) 13k | lỗi mạng 154k |
| M05 | **valid** 102k | **valid** 85k | **valid** 265k | **valid** 263k | **valid** 188k | **valid** 140k |
| M07 | **valid** 87k | **valid** 154k | lỗi mạng 0 | lỗi mạng 0 | **valid** 175k | unverified (tách claim) 14k |

## Tổng hợp

| Model | Đúng (valid) có PoC | Đúng không PoC | Lỗi mạng | Token |
|---|---|---|---:|---:|
| glm-5.3-flash | 3/5 | **5/5** | 0 | 917k |
| qwen3.8-flash | 2/5 | 2/5 | 3 run | 1,59M |
| mimo-v2.6-flash | 2/5 | 3/5 | 3 run | 1,29M |

Tổng khoảng **3,8M token**. Không tính khoảng 980k token của lần chạy qwen trước, bị hỏng vì máy khởi động lại.

## Nhận xét

- Không có ca nào mà bật PoC biến sai thành đúng. Ở model nhỏ, bật PoC còn làm điểm thấp hơn vì hai lý do có sẵn trong pipeline:
  - **PoC fail thì run dừng ngay** ở unverified (M04, cả 3 model). Model không được chấm từ mã nguồn nữa, trong khi lượt không PoC lại ra valid (glm). Nên đổi: PoC fail chỉ là một bằng chứng, model vẫn chấm tiếp.
  - **Bước tách claim không ổn định** (glm M03, mimo M07): model nói báo cáo thiếu, run dừng trước cả khi tới PoC. Lỗi này không liên quan PoC, chỉ là biến động giữa các lần chạy.
- Lỗi mạng tới OpenCode Go chiếm 6/20 run của qwen và mimo. Muốn so sánh nghiêm túc thì phải chạy lại các run đó, và nên chạy mỗi cấu hình vài lần, vì 1 run trên 1 finding chưa đủ để kết luận RQ1.
- Mỗi cấu hình chỉ chạy 1 lần trên 5 finding của 1 contest. Đây là thử nghiệm đường đi, chưa phải số liệu cho báo cáo.
