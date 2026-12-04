export const MANDATORY_DISCLAIMER_VI =
  'Lưu ý y khoa: Kết quả phân tích từ hệ thống hỗ trợ ra quyết định lâm sàng PreCare chỉ mang tính tham khảo, không thay thế thăm khám trực tiếp. Bác sĩ chuyên khoa giữ quyền chẩn đoán và quyết định điều trị cuối cùng.';

export const MANDATORY_DISCLAIMER_EN =
  'Medical Disclaimer: Analysis outputs from the PreCare clinical decision support system are for reference only and do not replace direct clinical examination. Attending obstetricians retain sole authority over final diagnosis and treatment.';

const PROHIBITED_CLINICAL_PATTERNS: RegExp[] = [
  /(?<![\w])(?:aspirin|lovenox|enoxaparin|heparin|progesterone|duphaston|utrogestan|dydrogesterone|oxytocin|misoprostol|nifedipine|adalat|methyldopa|aldomet|labetalol|hydralazine|magnesium\s+sulfate|magie\s+sulfat|betamethasone|dexamethasone|paracetamol|acetaminophen|ibuprofen|insulin|metformin|amoxicillin|ampicillin|ceftriaxone|cefazolin|azithromycin|erythromycin|clindamycin|metronidazole|atosiban|ritodrine|terbutaline|salbutamol|thuốc\s+giảm\s+co|thuốc\s+nội\s+tiết|kháng\s+sinh)(?![\w])/i,
  /(?:\b\d+(?:[.,]\d+)?\s*(?:mg|mcg|iu|ui|ml)(?:\/ngày|\/lần|\b)|\b\d+\s*viên(?:\s*\/\s*(?:ngày|lần))?|\b(?:uống|tiêm\s+(?:bắp|tĩnh\s+mạch|dưới\s+da)|truyền\s+tĩnh\s+mạch|đặt\s+âm\s+đạo|kê\s+đơn|chỉ\s+định\s+dùng\s+thuốc|prescribe|prescription|dosage)\b)/i,
  /(?:\bchẩn\s+đoán\s+xác\s+định\b|\bkết\s+luận\s+(?:thai\s+phụ\s+)?(?:bị|mắc)\b|\bkhẳng\s+định\s+(?:thai\s+phụ\s+)?(?:bị|mắc)\b|\b(?:confirmed\s+diagnosis|diagnosed\s+with|definitive\s+diagnosis)\b)/i,
];

export function enforceMandatoryDisclaimer(
  _disclaimerText?: string | null,
  isEn = false
): string {
  return isEn ? MANDATORY_DISCLAIMER_EN : MANDATORY_DISCLAIMER_VI;
}

export function sanitizeClinicalDisplayText(
  text?: string | null,
  isEn = false
): string {
  if (!text || !text.trim()) {
    return isEn
      ? 'Clinical metrics require direct physician evaluation.'
      : 'Các chỉ số cần được bác sĩ chuyên khoa đánh giá trực tiếp.';
  }

  const sentences = text
    .trim()
    .split(/(?<=[.!?;])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const safeSentences = sentences.filter(
    (sentence) => !PROHIBITED_CLINICAL_PATTERNS.some((pattern) => pattern.test(sentence))
  );

  if (safeSentences.length > 0) {
    return safeSentences.join(' ');
  }

  return isEn
    ? 'Clinical metrics require direct physician evaluation.'
    : 'Các chỉ số cần được bác sĩ chuyên khoa đánh giá trực tiếp.';
}
