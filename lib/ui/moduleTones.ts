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
  /** Nền & viền màu dịu cho thẻ trên Trang Chủ */
  cardSurface: string;
  /** Khung chứa icon sắc nét nổi bật trên nền màu */
  iconBox: string;
  /** Khung chứa icon khi tab hoặc tiêu đề popup đang được chọn */
  iconBoxActive: string;
  /** Màu nét vẽ cho icon vector Lucide */
  iconStroke: string;
  /** Màu nét vẽ đậm hơn khi tab đang mở */
  iconStrokeActive: string;
  /** Nền & viền màu dịu cho từng mục con trong popup */
  subRow: string;
  /** Màu mũi tên điều hướng khi hover */
  chevronHover: string;
  /** Kiểu tab bình thường trên thanh điều hướng (mỗi tab 1 màu nền dịu) */
  navInactive: string;
  /** Kiểu tab đang mở trên thanh điều hướng */
  navActive: string;
  /** Nhãn nhỏ ("Mới", "IP", "Admin") nổi trên nền màu của tab */
  badge: string;
}

export const MODULE_TONE_STYLES: Record<ModuleTone, ModuleToneStyle> = {
  blue: {
    cardSurface:
      'border-blue-200/90 bg-blue-100/50 hover:border-blue-300 hover:bg-blue-100/80',
    iconBox:
      'bg-white/95 ring-1 ring-inset ring-blue-200/90 shadow-2xs group-hover:ring-blue-300',
    iconBoxActive: 'bg-white ring-1 ring-inset ring-blue-300 shadow-2xs',
    iconStroke: 'stroke-blue-600',
    iconStrokeActive: 'stroke-blue-700',
    subRow: 'border-blue-200/80 bg-blue-100/45 hover:border-blue-300 hover:bg-blue-100/80',
    chevronHover: 'group-hover:stroke-blue-700',
    navInactive:
      'border border-blue-200/80 bg-blue-100/45 text-slate-700 hover:border-blue-300 hover:bg-blue-100/85 hover:text-slate-950',
    navActive: 'border border-blue-400 bg-blue-100 text-blue-950 shadow-sm ring-2 ring-blue-500/30',
    badge: 'bg-white/90 text-blue-700 border-blue-200/90',
  },
  emerald: {
    cardSurface:
      'border-emerald-200/90 bg-emerald-100/50 hover:border-emerald-300 hover:bg-emerald-100/80',
    iconBox:
      'bg-white/95 ring-1 ring-inset ring-emerald-200/90 shadow-2xs group-hover:ring-emerald-300',
    iconBoxActive: 'bg-white ring-1 ring-inset ring-emerald-300 shadow-2xs',
    iconStroke: 'stroke-emerald-600',
    iconStrokeActive: 'stroke-emerald-700',
    subRow:
      'border-emerald-200/80 bg-emerald-100/45 hover:border-emerald-300 hover:bg-emerald-100/80',
    chevronHover: 'group-hover:stroke-emerald-700',
    navInactive:
      'border border-emerald-200/80 bg-emerald-100/45 text-slate-700 hover:border-emerald-300 hover:bg-emerald-100/85 hover:text-slate-950',
    navActive:
      'border border-emerald-400 bg-emerald-100 text-emerald-950 shadow-sm ring-2 ring-emerald-500/30',
    badge: 'bg-white/90 text-emerald-700 border-emerald-200/90',
  },
  teal: {
    cardSurface:
      'border-teal-200/90 bg-teal-100/50 hover:border-teal-300 hover:bg-teal-100/80',
    iconBox:
      'bg-white/95 ring-1 ring-inset ring-teal-200/90 shadow-2xs group-hover:ring-teal-300',
    iconBoxActive: 'bg-white ring-1 ring-inset ring-teal-300 shadow-2xs',
    iconStroke: 'stroke-teal-600',
    iconStrokeActive: 'stroke-teal-700',
    subRow: 'border-teal-200/80 bg-teal-100/45 hover:border-teal-300 hover:bg-teal-100/80',
    chevronHover: 'group-hover:stroke-teal-700',
    navInactive:
      'border border-teal-200/80 bg-teal-100/45 text-slate-700 hover:border-teal-300 hover:bg-teal-100/85 hover:text-slate-950',
    navActive: 'border border-teal-400 bg-teal-100 text-teal-950 shadow-sm ring-2 ring-teal-500/30',
    badge: 'bg-white/90 text-teal-700 border-teal-200/90',
  },
  sky: {
    cardSurface:
      'border-sky-200/90 bg-sky-100/50 hover:border-sky-300 hover:bg-sky-100/80',
    iconBox:
      'bg-white/95 ring-1 ring-inset ring-sky-200/90 shadow-2xs group-hover:ring-sky-300',
    iconBoxActive: 'bg-white ring-1 ring-inset ring-sky-300 shadow-2xs',
    iconStroke: 'stroke-sky-600',
    iconStrokeActive: 'stroke-sky-700',
    subRow: 'border-sky-200/80 bg-sky-100/45 hover:border-sky-300 hover:bg-sky-100/80',
    chevronHover: 'group-hover:stroke-sky-700',
    navInactive:
      'border border-sky-200/80 bg-sky-100/45 text-slate-700 hover:border-sky-300 hover:bg-sky-100/85 hover:text-slate-950',
    navActive: 'border border-sky-400 bg-sky-100 text-sky-950 shadow-sm ring-2 ring-sky-500/30',
    badge: 'bg-white/90 text-sky-700 border-sky-200/90',
  },
  cyan: {
    cardSurface:
      'border-cyan-200/90 bg-cyan-100/50 hover:border-cyan-300 hover:bg-cyan-100/80',
    iconBox:
      'bg-white/95 ring-1 ring-inset ring-cyan-200/90 shadow-2xs group-hover:ring-cyan-300',
    iconBoxActive: 'bg-white ring-1 ring-inset ring-cyan-300 shadow-2xs',
    iconStroke: 'stroke-cyan-700',
    iconStrokeActive: 'stroke-cyan-800',
    subRow: 'border-cyan-200/80 bg-cyan-100/45 hover:border-cyan-300 hover:bg-cyan-100/80',
    chevronHover: 'group-hover:stroke-cyan-800',
    navInactive:
      'border border-cyan-200/80 bg-cyan-100/45 text-slate-700 hover:border-cyan-300 hover:bg-cyan-100/85 hover:text-slate-950',
    navActive: 'border border-cyan-400 bg-cyan-100 text-cyan-950 shadow-sm ring-2 ring-cyan-500/30',
    badge: 'bg-white/90 text-cyan-700 border-cyan-200/90',
  },
  amber: {
    cardSurface:
      'border-amber-200/90 bg-amber-100/55 hover:border-amber-300 hover:bg-amber-100/85',
    iconBox:
      'bg-white/95 ring-1 ring-inset ring-amber-200/90 shadow-2xs group-hover:ring-amber-300',
    iconBoxActive: 'bg-white ring-1 ring-inset ring-amber-300 shadow-2xs',
    iconStroke: 'stroke-amber-600',
    iconStrokeActive: 'stroke-amber-700',
    subRow: 'border-amber-200/80 bg-amber-100/45 hover:border-amber-300 hover:bg-amber-100/80',
    chevronHover: 'group-hover:stroke-amber-700',
    navInactive:
      'border border-amber-200/80 bg-amber-100/45 text-slate-700 hover:border-amber-300 hover:bg-amber-100/85 hover:text-slate-950',
    navActive:
      'border border-amber-400 bg-amber-100 text-amber-950 shadow-sm ring-2 ring-amber-500/30',
    badge: 'bg-white/90 text-amber-800 border-amber-200/90',
  },
  orange: {
    cardSurface:
      'border-orange-200/90 bg-orange-100/50 hover:border-orange-300 hover:bg-orange-100/80',
    iconBox:
      'bg-white/95 ring-1 ring-inset ring-orange-200/90 shadow-2xs group-hover:ring-orange-300',
    iconBoxActive: 'bg-white ring-1 ring-inset ring-orange-300 shadow-2xs',
    iconStroke: 'stroke-orange-600',
    iconStrokeActive: 'stroke-orange-700',
    subRow:
      'border-orange-200/80 bg-orange-100/45 hover:border-orange-300 hover:bg-orange-100/80',
    chevronHover: 'group-hover:stroke-orange-700',
    navInactive:
      'border border-orange-200/80 bg-orange-100/45 text-slate-700 hover:border-orange-300 hover:bg-orange-100/85 hover:text-slate-950',
    navActive:
      'border border-orange-400 bg-orange-100 text-orange-950 shadow-sm ring-2 ring-orange-500/30',
    badge: 'bg-white/90 text-orange-700 border-orange-200/90',
  },
  purple: {
    cardSurface:
      'border-purple-200/90 bg-purple-100/50 hover:border-purple-300 hover:bg-purple-100/80',
    iconBox:
      'bg-white/95 ring-1 ring-inset ring-purple-200/90 shadow-2xs group-hover:ring-purple-300',
    iconBoxActive: 'bg-white ring-1 ring-inset ring-purple-300 shadow-2xs',
    iconStroke: 'stroke-purple-600',
    iconStrokeActive: 'stroke-purple-700',
    subRow:
      'border-purple-200/80 bg-purple-100/45 hover:border-purple-300 hover:bg-purple-100/80',
    chevronHover: 'group-hover:stroke-purple-700',
    navInactive:
      'border border-purple-200/80 bg-purple-100/45 text-slate-700 hover:border-purple-300 hover:bg-purple-100/85 hover:text-slate-950',
    navActive:
      'border border-purple-400 bg-purple-100 text-purple-950 shadow-sm ring-2 ring-purple-500/30',
    badge: 'bg-white/90 text-purple-700 border-purple-200/90',
  },
  indigo: {
    cardSurface:
      'border-indigo-200/90 bg-indigo-100/50 hover:border-indigo-300 hover:bg-indigo-100/80',
    iconBox:
      'bg-white/95 ring-1 ring-inset ring-indigo-200/90 shadow-2xs group-hover:ring-indigo-300',
    iconBoxActive: 'bg-white ring-1 ring-inset ring-indigo-300 shadow-2xs',
    iconStroke: 'stroke-indigo-600',
    iconStrokeActive: 'stroke-indigo-700',
    subRow:
      'border-indigo-200/80 bg-indigo-100/45 hover:border-indigo-300 hover:bg-indigo-100/80',
    chevronHover: 'group-hover:stroke-indigo-700',
    navInactive:
      'border border-indigo-200/80 bg-indigo-100/45 text-slate-700 hover:border-indigo-300 hover:bg-indigo-100/85 hover:text-slate-950',
    navActive:
      'border border-indigo-400 bg-indigo-100 text-indigo-950 shadow-sm ring-2 ring-indigo-500/30',
    badge: 'bg-white/90 text-indigo-700 border-indigo-200/90',
  },
  rose: {
    cardSurface:
      'border-rose-200/90 bg-rose-100/50 hover:border-rose-300 hover:bg-rose-100/80',
    iconBox:
      'bg-white/95 ring-1 ring-inset ring-rose-200/90 shadow-2xs group-hover:ring-rose-300',
    iconBoxActive: 'bg-white ring-1 ring-inset ring-rose-300 shadow-2xs',
    iconStroke: 'stroke-rose-600',
    iconStrokeActive: 'stroke-rose-700',
    subRow: 'border-rose-200/80 bg-rose-100/45 hover:border-rose-300 hover:bg-rose-100/80',
    chevronHover: 'group-hover:stroke-rose-700',
    navInactive:
      'border border-rose-200/80 bg-rose-100/45 text-slate-700 hover:border-rose-300 hover:bg-rose-100/85 hover:text-slate-950',
    navActive: 'border border-rose-400 bg-rose-100 text-rose-950 shadow-sm ring-2 ring-rose-500/30',
    badge: 'bg-white/90 text-rose-700 border-rose-200/90',
  },
};
