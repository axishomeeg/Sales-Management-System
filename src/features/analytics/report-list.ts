import type { Perm } from '@/lib/permissions';

/** Every report and what a person needs to open it. The menu and the page read the same list. */
export const REPORTS: { key: string; label: string; question: string; needs: Perm[] }[] = [
  { key: 'funnel', label: 'دورة الطلب', question: 'من أول ما الطلب ييجي لحد ما العميل يستلمه، بنخسر فين؟', needs: ['orders.view'] },
  { key: 'products', label: 'أداء المنتجات', question: 'إيه اللي بيبيع، وإيه اللي بيرجع؟', needs: ['orders.view'] },
  { key: 'statuses', label: 'الحالات والمصادر', question: 'الطلبات فين دلوقتي، وجاية منين؟', needs: ['orders.view'] },
  { key: 'team', label: 'أداء الفريق والبونص', question: 'مين سجّل وأكّد وسلّم، ومين يستحق كام؟', needs: ['orders.view', 'team'] },
  { key: 'ads', label: 'الإعلانات', question: 'صرفنا كام على الإعلانات، ورجّعت كام؟', needs: ['orders.view', 'expenses.view'] },
  { key: 'profit', label: 'الحسابات والأرباح', question: 'دخل كام، راح فين، وفضل كام؟', needs: ['orders.view', 'finance', 'expenses.view'] },
  { key: 'purchases', label: 'المشتريات والموردين', question: 'اشترينا بكام، دفعنا كام، وعلينا كام؟', needs: ['finance'] },
  { key: 'expenses', label: 'المصروفات', question: 'المصاريف راحت فين؟', needs: ['expenses.view'] },
  { key: 'returns', label: 'المرتجعات والتوالف', question: 'إيه اللي بيرجع وليه؟', needs: ['orders.view'] },
  { key: 'governorates', label: 'المحافظات', question: 'أي محافظة بتطلب أكتر وأيها بتستلم أحسن؟', needs: ['orders.view'] },
];
