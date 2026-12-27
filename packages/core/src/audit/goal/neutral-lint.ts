/**
 * Bước tách chỉ mô tả code làm gì, không đánh giá đúng sai (plan 5.3). Sau này RAG tra bug cũ theo `action`: bước đã
 * có ý kiến lỗi thì RAG chỉ tìm lại đúng ý kiến đó. Danh sách cố ý ngắn, chỉ bắt từ đánh giá rõ ràng.
 */
const Evaluative = [
  /\bvulnerab/i,
  /\bexploit/i,
  /\battack/i,
  /\bbug\b/i,
  /\bunsafe\b/i,
  /\binsecure\b/i,
  /\bmissing (check|validation|guard)/i,
  /\bincorrect(ly)?\b/i,
  /\bwrong(ly)?\b/i,
  /\bshould\b/i,
  /\bfails? to\b/i,
  /\bwithout (checking|validating|verifying)\b/i,
  /\breentran/i,
  /\blỗ hổng\b/i,
  /\blỗi\b/i,
  /\bsai\b/i,
  /\bthiếu kiểm/i,
  /\bnên\b/i,
]

/** Các từ đánh giá tìm thấy trong `text` (rỗng = trung lập). */
export const evaluativeTerms = (text: string): string[] =>
  Evaluative.map((pattern) => pattern.exec(text)?.[0]).filter((hit): hit is string => hit !== undefined)
