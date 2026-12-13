import type { ConsultationPriorityTopic } from '../types/consultation.types';
import { urgentConsultationNotice } from './consultationSafety';

type LocalizedText = Record<'vi' | 'en', string>;

export interface ConsultationTemplate {
  label: LocalizedText;
  message: LocalizedText;
  guidance?: LocalizedText;
  priorityTopic?: ConsultationPriorityTopic;
}

export const consultationTemplateGroups: {
  label: LocalizedText;
  templates: ConsultationTemplate[];
}[] = [
  {
    label: { vi: 'Ăn uống & sinh hoạt', en: 'Food & daily activities' },
    templates: [
      {
        label: { vi: 'Nghén & dinh dưỡng', en: 'Morning sickness & nutrition' },
        message: {
          vi: 'Bác sĩ ơi, em đang bị nghén và băn khoăn ăn uống sao cho bé đủ chất, mẹ tăng cân hợp lý. Bác sĩ tư vấn giúp em ạ.',
          en: 'I have morning sickness and would like advice on getting enough nutrients and gaining weight during pregnancy.',
        },
      },
      {
        label: { vi: 'Mất ngủ / đau lưng / chuột rút', en: 'Sleep, back pain & cramps' },
        message: {
          vi: 'Gần đây em hay bị mất ngủ, chuột rút, đau lưng (hoặc trào ngược). Bác sĩ cho em xin lời khuyên chăm sóc tại nhà an toàn ạ.',
          en: 'I have been having trouble sleeping, cramps, back pain, or reflux. What can I safely do at home?',
        },
      },
      {
        label: { vi: 'Đi lại & vận động', en: 'Travel & activity' },
        message: {
          vi: 'Ở tuần thai hiện tại, em có đi xe đường xa, đi máy bay hoặc tập đi bộ/yoga nhẹ được không bác sĩ?',
          en: 'At this stage of pregnancy, can I take long rides, fly, walk, or do gentle yoga?',
        },
      },
    ],
  },
  {
    label: { vi: 'Dấu hiệu cơ thể', en: 'Symptoms' },
    templates: [
      {
        label: { vi: 'Thai máy ít / không thấy thai máy', en: 'Reduced or absent fetal movement' },
        message: {
          vi: 'Em thấy bé máy ít hơn bình thường hoặc không thấy bé máy.',
          en: 'My baby is moving less than usual or I cannot feel any movement.',
        },
        guidance: urgentConsultationNotice,
        priorityTopic: 'reduced_fetal_movement',
      },
      {
        label: { vi: 'Đau bụng / gò bụng', en: 'Belly pain or tightening' },
        message: {
          vi: 'Em thấy đau râm ran bụng dưới (hoặc bụng gò cứng từng cơn), bác sĩ xem giúp em có cần đi khám kiểm tra không ạ?',
          en: 'I have mild lower belly pain or tightening that comes and goes. Should I get checked?',
        },
        guidance: {
          vi: 'Nếu đau bụng hoặc cơn gò tăng dần, hãy đi khám trực tiếp. Nếu đau dữ dội hoặc không giảm, hãy đi khám ngay.',
          en: 'Seek in-person care if the pain or tightening gets worse. Get care right away if the pain is severe or does not go away.',
        },
        priorityTopic: 'abdominal_pain',
      },
      {
        label: { vi: 'Ra dịch / máu bất thường', en: 'Unusual discharge or bleeding' },
        message: {
          vi: 'Em thấy có ra chút máu, khí hư lạ hoặc ra nhiều nước, tình trạng này em nên đến cơ sở y tế kiểm tra ngay phải không bác sĩ?',
          en: 'I noticed some bleeding, unusual discharge, or leaking fluid. Should I get checked in person right away?',
        },
        guidance: {
          vi: 'Nếu đang ra máu, rỉ nước hoặc có dịch bất thường, hãy đến cơ sở y tế để được kiểm tra ngay. Đừng chờ phản hồi trong chat.',
          en: 'If you are bleeding, leaking fluid, or have unusual discharge, seek in-person care now. Do not wait for a chat reply.',
        },
        priorityTopic: 'bleeding_or_fluid',
      },
      {
        label: { vi: 'Phù / chóng mặt / huyết áp', en: 'Swelling, dizziness & blood pressure' },
        message: {
          vi: 'Em hay bị phù tay chân, đau đầu, hoa mắt (hoặc huyết áp, cân nặng thay đổi bất thường), em cần theo dõi và đi khám khi nào ạ?',
          en: 'I have swelling, headaches, vision changes, or unusual changes in blood pressure or weight. When should I seek care?',
        },
        guidance: {
          vi: 'Nếu các triệu chứng kéo dài, hãy đi khám để kiểm tra huyết áp. Nếu nhìn mờ, đau đầu dữ dội, ngất hoặc phù nhiều ở mặt hay tay, hãy đi khám ngay.',
          en: 'If symptoms persist, get your blood pressure checked in person. Get care right away for vision changes, a severe headache, fainting, or severe swelling of the face or hands.',
        },
        priorityTopic: 'swelling_or_blood_pressure',
      },
      {
        label: { vi: 'Sốt / cảm cúm / tiêu hóa', en: 'Fever, cold & digestion' },
        message: {
          vi: 'Em đang bị sốt, ho, cảm cúm (hoặc rối loạn tiêu hóa), tình trạng này có ảnh hưởng đến bé không và khi nào em cần đi khám ạ?',
          en: 'I have a fever, cough, cold symptoms, or digestive problems. Could this affect my baby, and when should I seek care?',
        },
        guidance: {
          vi: 'Hãy hỏi bác sĩ trước khi dùng thuốc. Nếu sốt từ 38°C hoặc mệt nhiều, hãy đi khám trực tiếp ngay.',
          en: 'Ask your doctor before taking medicine. Seek in-person care right away if your temperature is 38°C (100.4°F) or higher or you feel very unwell.',
        },
      },
    ],
  },
];
