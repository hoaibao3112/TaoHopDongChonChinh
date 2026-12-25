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
  /** Nền & viền màu đậm rõ nét cho thẻ trên Trang Chủ */
  cardSurface: string;
  /** Khung chứa icon trắng sáng nổi bật trên nền màu đậm */
  iconBox: string;
  /** Khung chứa icon khi tab hoặc tiêu đề popup đang được chọn */
  iconBoxActive: string;
  /** Màu nét vẽ đậm cho icon vector Lucide */
  iconStroke: string;
  /** Màu nét vẽ khi tab đang mở */
  iconStrokeActive: string;
  /** Nền & viền màu cho từng mục con trong popup */
  subRow: string;
  /** Màu mũi tên điều hướng khi hover */
  chevronHover: string;
  /** Kiểu tab bình thường trên thanh điều hướng (nền màu rõ nét) */
  navInactive: string;
  /** Kiểu tab đang mở trên thanh điều hướng */
  navActive: string;
  /** Nhãn nhỏ ("Mới", "IP", "Admin") nổi trên nền màu của tab */
  badge: string;
}

export const MODULE_TONE_STYLES: Record<ModuleTone, ModuleToneStyle> = {
  blue: {
    cardSurface: 'border-blue-300 bg-blue-200 hover:border-blue-400 hover:bg-blue-300/75',
    iconBox: 'bg-white ring-1 ring-inset ring-blue-300 shadow-xs group-hover:ring-blue-400',
    iconBoxActive: 'bg-white ring-1 ring-inset ring-blue-400 shadow-xs',
    iconStroke: 'stroke-blue-700',
    iconStrokeActive: 'stroke-blue-700',
    subRow: 'border-blue-300/80 bg-blue-100 hover:border-blue-400 hover:bg-blue-200/80',
    chevronHover: 'group-hover:stroke-blue-700',
    navInactive:
      'border border-blue-300/90 bg-blue-200/75 text-slate-900 hover:border-blue-400 hover:bg-blue-200',
    navActive: 'border border-blue-500 bg-blue-300 text-blue-950 shadow-sm ring-2 ring-blue-500/35',
    badge: 'bg-white text-blue-700 border-blue-300',
  },
  emerald: {
    cardSurface:
      'border-emerald-300 bg-emerald-200 hover:border-emerald-400 hover:bg-emerald-300/75',
    iconBox:
      'bg-white ring-1 ring-inset ring-emerald-300 shadow-xs group-hover:ring-emerald-400',
    iconBoxActive: 'bg-white ring-1 ring-inset ring-emerald-400 shadow-xs',
    iconStroke: 'stroke-emerald-700',
    iconStrokeActive: 'stroke-emerald-700',
    subRow:
      'border-emerald-300/80 bg-emerald-100 hover:border-emerald-400 hover:bg-emerald-200/80',
    chevronHover: 'group-hover:stroke-emerald-700',
    navInactive:
      'border border-emerald-300/90 bg-emerald-200/75 text-slate-900 hover:border-emerald-400 hover:bg-emerald-200',
    navActive:
      'border border-emerald-500 bg-emerald-300 text-emerald-950 shadow-sm ring-2 ring-emerald-500/35',
    badge: 'bg-white text-emerald-700 border-emerald-300',
  },
  teal: {
    cardSurface: 'border-teal-300 bg-teal-200 hover:border-teal-400 hover:bg-teal-300/75',
    iconBox: 'bg-white ring-1 ring-inset ring-teal-300 shadow-xs group-hover:ring-teal-400',
    iconBoxActive: 'bg-white ring-1 ring-inset ring-teal-400 shadow-xs',
    iconStroke: 'stroke-teal-700',
    iconStrokeActive: 'stroke-teal-700',
    subRow: 'border-teal-300/80 bg-teal-100 hover:border-teal-400 hover:bg-teal-200/80',
    chevronHover: 'group-hover:stroke-teal-700',
    navInactive:
      'border border-teal-300/90 bg-teal-200/75 text-slate-900 hover:border-teal-400 hover:bg-teal-200',
    navActive: 'border border-teal-500 bg-teal-300 text-teal-950 shadow-sm ring-2 ring-teal-500/35',
    badge: 'bg-white text-teal-700 border-teal-300',
  },
  sky: {
    cardSurface: 'border-sky-300 bg-sky-200 hover:border-sky-400 hover:bg-sky-300/75',
    iconBox: 'bg-white ring-1 ring-inset ring-sky-300 shadow-xs group-hover:ring-sky-400',
    iconBoxActive: 'bg-white ring-1 ring-inset ring-sky-400 shadow-xs',
    iconStroke: 'stroke-sky-700',
    iconStrokeActive: 'stroke-sky-700',
    subRow: 'border-sky-300/80 bg-sky-100 hover:border-sky-400 hover:bg-sky-200/80',
    chevronHover: 'group-hover:stroke-sky-700',
    navInactive:
      'border border-sky-300/90 bg-sky-200/75 text-slate-900 hover:border-sky-400 hover:bg-sky-200',
    navActive: 'border border-sky-500 bg-sky-300 text-sky-950 shadow-sm ring-2 ring-sky-500/35',
    badge: 'bg-white text-sky-700 border-sky-300',
  },
  cyan: {
    cardSurface: 'border-cyan-300 bg-cyan-200 hover:border-cyan-400 hover:bg-cyan-300/75',
    iconBox: 'bg-white ring-1 ring-inset ring-cyan-300 shadow-xs group-hover:ring-cyan-400',
    iconBoxActive: 'bg-white ring-1 ring-inset ring-cyan-400 shadow-xs',
    iconStroke: 'stroke-cyan-700',
    iconStrokeActive: 'stroke-cyan-800',
    subRow: 'border-cyan-300/80 bg-cyan-100 hover:border-cyan-400 hover:bg-cyan-200/80',
    chevronHover: 'group-hover:stroke-cyan-800',
    navInactive:
      'border border-cyan-300/90 bg-cyan-200/75 text-slate-900 hover:border-cyan-400 hover:bg-cyan-200',
    navActive: 'border border-cyan-500 bg-cyan-300 text-cyan-950 shadow-sm ring-2 ring-cyan-500/35',
    badge: 'bg-white text-cyan-700 border-cyan-300',
  },
  amber: {
    cardSurface: 'border-amber-300 bg-amber-200 hover:border-amber-400 hover:bg-amber-300/75',
    iconBox: 'bg-white ring-1 ring-inset ring-amber-300 shadow-xs group-hover:ring-amber-400',
    iconBoxActive: 'bg-white ring-1 ring-inset ring-amber-400 shadow-xs',
    iconStroke: 'stroke-amber-700',
    iconStrokeActive: 'stroke-amber-700',
    subRow: 'border-amber-300/80 bg-amber-100 hover:border-amber-400 hover:bg-amber-200/80',
    chevronHover: 'group-hover:stroke-amber-700',
    navInactive:
      'border border-amber-300/90 bg-amber-200/75 text-slate-900 hover:border-amber-400 hover:bg-amber-200',
    navActive:
      'border border-amber-500 bg-amber-300 text-amber-950 shadow-sm ring-2 ring-amber-500/35',
    badge: 'bg-white text-amber-800 border-amber-300',
  },
  orange: {
    cardSurface: 'border-orange-300 bg-orange-200 hover:border-orange-400 hover:bg-orange-300/75',
    iconBox: 'bg-white ring-1 ring-inset ring-orange-300 shadow-xs group-hover:ring-orange-400',
    iconBoxActive: 'bg-white ring-1 ring-inset ring-orange-400 shadow-xs',
    iconStroke: 'stroke-orange-700',
    iconStrokeActive: 'stroke-orange-700',
    subRow: 'border-orange-300/80 bg-orange-100 hover:border-orange-400 hover:bg-orange-200/80',
    chevronHover: 'group-hover:stroke-orange-700',
    navInactive:
      'border border-orange-300/90 bg-orange-200/75 text-slate-900 hover:border-orange-400 hover:bg-orange-200',
    navActive:
      'border border-orange-500 bg-orange-300 text-orange-950 shadow-sm ring-2 ring-orange-500/35',
    badge: 'bg-white text-orange-700 border-orange-300',
  },
  purple: {
    cardSurface: 'border-purple-300 bg-purple-200 hover:border-purple-400 hover:bg-purple-300/75',
    iconBox: 'bg-white ring-1 ring-inset ring-purple-300 shadow-xs group-hover:ring-purple-400',
    iconBoxActive: 'bg-white ring-1 ring-inset ring-purple-400 shadow-xs',
    iconStroke: 'stroke-purple-700',
    iconStrokeActive: 'stroke-purple-700',
    subRow: 'border-purple-300/80 bg-purple-100 hover:border-purple-400 hover:bg-purple-200/80',
    chevronHover: 'group-hover:stroke-purple-700',
    navInactive:
      'border border-purple-300/90 bg-purple-200/75 text-slate-900 hover:border-purple-400 hover:bg-purple-200',
    navActive:
      'border border-purple-500 bg-purple-300 text-purple-950 shadow-sm ring-2 ring-purple-500/35',
    badge: 'bg-white text-purple-700 border-purple-300',
  },
  indigo: {
    cardSurface: 'border-indigo-300 bg-indigo-200 hover:border-indigo-400 hover:bg-indigo-300/75',
    iconBox: 'bg-white ring-1 ring-inset ring-indigo-300 shadow-xs group-hover:ring-indigo-400',
    iconBoxActive: 'bg-white ring-1 ring-inset ring-indigo-400 shadow-xs',
    iconStroke: 'stroke-indigo-700',
    iconStrokeActive: 'stroke-indigo-700',
    subRow: 'border-indigo-300/80 bg-indigo-100 hover:border-indigo-400 hover:bg-indigo-200/80',
    chevronHover: 'group-hover:stroke-indigo-700',
    navInactive:
      'border border-indigo-300/90 bg-indigo-200/75 text-slate-900 hover:border-indigo-400 hover:bg-indigo-200',
    navActive:
      'border border-indigo-500 bg-indigo-300 text-indigo-950 shadow-sm ring-2 ring-indigo-500/35',
    badge: 'bg-white text-indigo-700 border-indigo-300',
  },
  rose: {
    cardSurface: 'border-rose-300 bg-rose-200 hover:border-rose-400 hover:bg-rose-300/75',
    iconBox: 'bg-white ring-1 ring-inset ring-rose-300 shadow-xs group-hover:ring-rose-400',
    iconBoxActive: 'bg-white ring-1 ring-inset ring-rose-400 shadow-xs',
    iconStroke: 'stroke-rose-700',
    iconStrokeActive: 'stroke-rose-700',
    subRow: 'border-rose-300/80 bg-rose-100 hover:border-rose-400 hover:bg-rose-200/80',
    chevronHover: 'group-hover:stroke-rose-700',
    navInactive:
      'border border-rose-300/90 bg-rose-200/75 text-slate-900 hover:border-rose-400 hover:bg-rose-200',
    navActive: 'border border-rose-500 bg-rose-300 text-rose-950 shadow-sm ring-2 ring-rose-500/35',
    badge: 'bg-white text-rose-700 border-rose-300',
  },
};
