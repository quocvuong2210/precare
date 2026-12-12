export const consultationScopeNotice = {
  vi: 'Chat dùng để tư vấn và giải thích chỉ số. Chat không chẩn đoán, kê đơn hay thay thế cấp cứu.',
  en: 'Chat provides guidance and explains measurements. It does not diagnose, prescribe, or replace emergency care.',
};

export const urgentConsultationNotice = {
  vi: 'Nếu bé máy ít hơn bình thường, ngừng máy hoặc bạn đang có dấu hiệu nguy hiểm, hãy đến cơ sở y tế ngay. Đừng chờ phản hồi trong chat.',
  en: 'If your baby is moving less than usual, has stopped moving, or you have an urgent warning sign, seek care now. Do not wait for a chat reply.',
};

const reducedFetalMovement = [
  /\b(?:thai nhi|thai|em be|be|con)\s+(?:khong (?:con )?|it |giam |ngung )(?:cu dong|dong day|dong|dap|may)\b/,
  /\b(?:khong (?:con )?thay|khong cam nhan(?: duoc)?|chua thay)\s+(?:thai nhi|thai|em be|be|con)\s+(?:cu dong|dong day|dong|dap|may)\b/,
  /\b(?:thai may (?:it|giam)|(?:be|con) (?:may|dap) it|giam cu dong thai|mat thai may)\b/,
  /\b(?:baby|fetus)\s+(?:has )?(?:stopped moving|is not moving|isn't moving|not moving|is moving less|moving less)\b|\b(?:no|reduced|decreased) fetal movement\b/,
];

const bleedingOrFluid = /\b(?:ra mau am dao|chay mau am dao|ri oi|vo oi|vaginal bleeding|leaking amniotic fluid)\b/;

export function detectUrgentConsultationTopic(draft: string) {
  const normalized = draft.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
  if (reducedFetalMovement.some((pattern) => pattern.test(normalized))) return 'reduced_fetal_movement';
  if (bleedingOrFluid.test(normalized)) return 'bleeding_or_fluid';
  return null;
}
