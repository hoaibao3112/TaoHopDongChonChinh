export type ModuleTone =
  | 'blue'
  | 'emerald'
  | 'teal'
  | 'sky'
  | 'cyan'
  | 'amber'
  | 'orange'
  | 'purple'
  | 'indigo'
  | 'rose';

export interface ModuleToneStyle {
  /** Khung bo góc nền màu dịu cho icon (mặc định + hover khi nằm trong group) */
  iconBox: string;
  /** Khung bo góc khi tab hoặc mục đang được chọn */
  iconBoxActive: string;
  /** Màu nét vẽ cho icon vector Lucide */
  iconStroke: string;
  /** Viền thẻ trên Trang Chủ khi hover */
  cardHover: string;
  /** Nền & viền mục con trong popup khi hover */
  subRowHover: string;
  /** Màu mũi tên điều hướng khi hover */
  chevronHover: string;
  /** Kiểu tab đang mở trên thanh điều hướng */
  navActive: string;
  /** Nhãn nhỏ ("Mới", "IP", "Admin") cùng tông */
  badge: string;
}

export const MODULE_TONE_STYLES: Record<ModuleTone, ModuleToneStyle> = {
  blue: {
    iconBox:
      'bg-blue-50 ring-1 ring-inset ring-blue-200/80 group-hover:bg-blue-100/80 group-hover:ring-blue-300',
    iconBoxActive: 'bg-blue-100 ring-1 ring-inset ring-blue-300/90',
    iconStroke: 'stroke-blue-600',
    cardHover: 'border-slate-200/90 hover:border-blue-300/90',
    subRowHover: 'border-slate-200/80 bg-slate-50/60 hover:border-blue-300/80 hover:bg-blue-50/40',
    chevronHover: 'group-hover:stroke-blue-600',
    navActive: 'bg-white text-blue-700 shadow-sm ring-1 ring-blue-500/35',
    badge: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  emerald: {
    iconBox:
      'bg-emerald-50 ring-1 ring-inset ring-emerald-200/80 group-hover:bg-emerald-100/80 group-hover:ring-emerald-300',
    iconBoxActive: 'bg-emerald-100 ring-1 ring-inset ring-emerald-300/90',
    iconStroke: 'stroke-emerald-600',
    cardHover: 'border-slate-200/90 hover:border-emerald-300/90',
    subRowHover:
      'border-slate-200/80 bg-slate-50/60 hover:border-emerald-300/80 hover:bg-emerald-50/40',
    chevronHover: 'group-hover:stroke-emerald-600',
    navActive: 'bg-white text-emerald-800 shadow-sm ring-1 ring-emerald-500/35',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  teal: {
    iconBox:
      'bg-teal-50 ring-1 ring-inset ring-teal-200/80 group-hover:bg-teal-100/80 group-hover:ring-teal-300',
    iconBoxActive: 'bg-teal-100 ring-1 ring-inset ring-teal-300/90',
    iconStroke: 'stroke-teal-600',
    cardHover: 'border-slate-200/90 hover:border-teal-300/90',
    subRowHover: 'border-slate-200/80 bg-slate-50/60 hover:border-teal-300/80 hover:bg-teal-50/40',
    chevronHover: 'group-hover:stroke-teal-600',
    navActive: 'bg-white text-teal-800 shadow-sm ring-1 ring-teal-500/35',
    badge: 'bg-teal-50 text-teal-700 border-teal-200',
  },
  sky: {
    iconBox:
      'bg-sky-50 ring-1 ring-inset ring-sky-200/80 group-hover:bg-sky-100/80 group-hover:ring-sky-300',
    iconBoxActive: 'bg-sky-100 ring-1 ring-inset ring-sky-300/90',
    iconStroke: 'stroke-sky-600',
    cardHover: 'border-slate-200/90 hover:border-sky-300/90',
    subRowHover: 'border-slate-200/80 bg-slate-50/60 hover:border-sky-300/80 hover:bg-sky-50/40',
    chevronHover: 'group-hover:stroke-sky-600',
    navActive: 'bg-white text-sky-800 shadow-sm ring-1 ring-sky-500/35',
    badge: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  cyan: {
    iconBox:
      'bg-cyan-50 ring-1 ring-inset ring-cyan-200/80 group-hover:bg-cyan-100/80 group-hover:ring-cyan-300',
    iconBoxActive: 'bg-cyan-100 ring-1 ring-inset ring-cyan-300/90',
    iconStroke: 'stroke-cyan-700',
    cardHover: 'border-slate-200/90 hover:border-cyan-300/90',
    subRowHover: 'border-slate-200/80 bg-slate-50/60 hover:border-cyan-300/80 hover:bg-cyan-50/40',
    chevronHover: 'group-hover:stroke-cyan-700',
    navActive: 'bg-white text-cyan-800 shadow-sm ring-1 ring-cyan-500/35',
    badge: 'bg-cyan-50 text-cyan-700 border-cyan-200',
  },
  amber: {
    iconBox:
      'bg-amber-50 ring-1 ring-inset ring-amber-200/80 group-hover:bg-amber-100/80 group-hover:ring-amber-300',
    iconBoxActive: 'bg-amber-100 ring-1 ring-inset ring-amber-300/90',
    iconStroke: 'stroke-amber-600',
    cardHover: 'border-slate-200/90 hover:border-amber-300/90',
    subRowHover: 'border-slate-200/80 bg-slate-50/60 hover:border-amber-300/80 hover:bg-amber-50/40',
    chevronHover: 'group-hover:stroke-amber-600',
    navActive: 'bg-white text-amber-800 shadow-sm ring-1 ring-amber-500/35',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  orange: {
    iconBox:
      'bg-orange-50 ring-1 ring-inset ring-orange-200/80 group-hover:bg-orange-100/80 group-hover:ring-orange-300',
    iconBoxActive: 'bg-orange-100 ring-1 ring-inset ring-orange-300/90',
    iconStroke: 'stroke-orange-600',
    cardHover: 'border-slate-200/90 hover:border-orange-300/90',
    subRowHover:
      'border-slate-200/80 bg-slate-50/60 hover:border-orange-300/80 hover:bg-orange-50/40',
    chevronHover: 'group-hover:stroke-orange-600',
    navActive: 'bg-white text-orange-800 shadow-sm ring-1 ring-orange-500/35',
    badge: 'bg-orange-50 text-orange-700 border-orange-200',
  },
  purple: {
    iconBox:
      'bg-purple-50 ring-1 ring-inset ring-purple-200/80 group-hover:bg-purple-100/80 group-hover:ring-purple-300',
    iconBoxActive: 'bg-purple-100 ring-1 ring-inset ring-purple-300/90',
    iconStroke: 'stroke-purple-600',
    cardHover: 'border-slate-200/90 hover:border-purple-300/90',
    subRowHover:
      'border-slate-200/80 bg-slate-50/60 hover:border-purple-300/80 hover:bg-purple-50/40',
    chevronHover: 'group-hover:stroke-purple-600',
    navActive: 'bg-white text-purple-800 shadow-sm ring-1 ring-purple-500/35',
    badge: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  indigo: {
    iconBox:
      'bg-indigo-50 ring-1 ring-inset ring-indigo-200/80 group-hover:bg-indigo-100/80 group-hover:ring-indigo-300',
    iconBoxActive: 'bg-indigo-100 ring-1 ring-inset ring-indigo-300/90',
    iconStroke: 'stroke-indigo-600',
    cardHover: 'border-slate-200/90 hover:border-indigo-300/90',
    subRowHover:
      'border-slate-200/80 bg-slate-50/60 hover:border-indigo-300/80 hover:bg-indigo-50/40',
    chevronHover: 'group-hover:stroke-indigo-600',
    navActive: 'bg-white text-indigo-800 shadow-sm ring-1 ring-indigo-500/35',
    badge: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  rose: {
    iconBox:
      'bg-rose-50 ring-1 ring-inset ring-rose-200/80 group-hover:bg-rose-100/80 group-hover:ring-rose-300',
    iconBoxActive: 'bg-rose-100 ring-1 ring-inset ring-rose-300/90',
    iconStroke: 'stroke-rose-600',
    cardHover: 'border-slate-200/90 hover:border-rose-300/90',
    subRowHover: 'border-slate-200/80 bg-slate-50/60 hover:border-rose-300/80 hover:bg-rose-50/40',
    chevronHover: 'group-hover:stroke-rose-600',
    navActive: 'bg-white text-rose-700 shadow-sm ring-1 ring-rose-500/35',
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
  },
};
