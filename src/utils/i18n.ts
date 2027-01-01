import type { Lang } from '../types/fuel';

export interface TranslationStrings {
  store: string;
  dash: string;
  calc: string;
  tank: string;
  rep: string;
  ai: string;
  set: string;
  save: string;
  installApp: string;
  openDashboard: string;
  loginStart: string;
  multiVehicleEntry: string;
  tankRefill: string;
  dailyReceipt: string;
  addRefill: string;
  printPdf: string;
  exportCsv: string;
  share: string;
  copied: string;
  logout: string;
  downloadBackup: string;
  importBackup: string;
  ask: string;
}

export const TRANSLATIONS: Record<Lang, TranslationStrings> = {
  en: {
    store: 'App Store',
    dash: 'Dashboard',
    calc: 'Calculator',
    tank: 'Tank & Receipt',
    rep: 'Reports',
    ai: 'Nahid AI',
    set: 'Settings',
    save: 'Calculate & Save',
    installApp: 'Install App',
    openDashboard: 'Open Dashboard',
    loginStart: 'Login / Start',
    multiVehicleEntry: 'Multi-Vehicle Entry',
    tankRefill: 'Tank Refill',
    dailyReceipt: 'Daily Receipt',
    addRefill: 'Add Refill',
    printPdf: 'Print / PDF',
    exportCsv: 'Excel / CSV',
    share: 'Share',
    copied: 'Copied',
    logout: 'Logout',
    downloadBackup: 'Download JSON Backup',
    importBackup: 'Import JSON Backup',
    ask: 'Ask',
  },
  bn: {
    store: 'অ্যাপ স্টোর',
    dash: 'ড্যাশবোর্ড',
    calc: 'ক্যালকুলেটর',
    tank: 'ট্যাংক ও রসিদ',
    rep: 'রিপোর্ট',
    ai: 'Nahid AI',
    set: 'সেটিংস',
    save: 'হিসাব ও সেভ করুন',
    installApp: 'ইনস্টল অ্যাপ',
    openDashboard: 'ড্যাশবোর্ড খুলুন',
    loginStart: 'লগইন / শুরু',
    multiVehicleEntry: 'মাল্টি-ভেহিকেল এন্ট্রি',
    tankRefill: 'ট্যাংক রিফিল',
    dailyReceipt: 'দৈনিক রসিদ',
    addRefill: 'রিফিল যোগ করুন',
    printPdf: 'প্রিন্ট / PDF',
    exportCsv: 'এক্সেল / CSV',
    share: 'শেয়ার',
    copied: 'কপি হয়েছে',
    logout: 'লগআউট',
    downloadBackup: 'JSON ব্যাকআপ ডাউনলোড',
    importBackup: 'JSON ব্যাকআপ ইম্পোর্ট',
    ask: 'জিজ্ঞাসা',
  },
  ms: {
    store: 'Kedai App',
    dash: 'Papan Pemuka',
    calc: 'Kalkulator',
    tank: 'Tangki & Resit',
    rep: 'Laporan',
    ai: 'Nahid AI',
    set: 'Tetapan',
    save: 'Kira & Simpan',
    installApp: 'Pasang App',
    openDashboard: 'Buka Pemuka',
    loginStart: 'Log Masuk',
    multiVehicleEntry: 'Entri Kenderaan',
    tankRefill: 'Isi Semula Tangki',
    dailyReceipt: 'Resit Harian',
    addRefill: 'Tambah Refill',
    printPdf: 'Cetak / PDF',
    exportCsv: 'Excel / CSV',
    share: 'Kongsi',
    copied: 'Disalin',
    logout: 'Log Keluar',
    downloadBackup: 'Muat Turun Sandaran',
    importBackup: 'Import Sandaran JSON',
    ask: 'Tanya',
  },
};
