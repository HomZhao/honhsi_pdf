/**
 * Interface strings for the five languages supported by Honhsi PDF.
 * Pure data and formatting helpers only: both the extension host and the webview import it.
 */
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_IDS,
  isLanguageSettingId,
  type LanguageId,
  type LanguageSettingId,
} from './protocol';

export interface BookmarkDateMessages {
  justNow: string;
  minutesAgo: (count: number) => string;
  today: (clock: string) => string;
  yesterday: (clock: string) => string;
  monthDay: (month: number, day: number) => string;
  yearMonthDay: (year: number, month: number, day: number) => string;
}

const zhCN = {
  pageStatus: (page: number, total: number): string => `第 ${page} 页，共 ${total} 页`,
  pageFallback: (page: number): string => `第 ${page} 页`,
  jumpToPage: (page: number): string => `跳转到第 ${page} 页`,
  openExternalLabel: (url: string): string => `打开外部链接：${url}`,
  links: {
    firstPage: '转到第一页',
    lastPage: '转到最后一页',
    nextPage: '转到下一页',
    prevPage: '转到上一页',
  },
  unnamedChapter: '未命名章节',
  shell: {
    openingDoc: '正在打开…',
    readingControls: '阅读控制',
    pageNav: '翻页',
    prevPage: '上一页',
    prevPageTitle: '上一页 (Alt + ←)',
    currentPage: '当前页',
    nextPage: '下一页',
    nextPageTitle: '下一页 (Alt + →)',
    zoomControls: '缩放',
    zoomOut: '缩小',
    zoomIn: '放大',
    zoomMenu: '缩放方式',
    tabBookmarks: '书签',
    tabOutline: '目录',
    readingNav: '阅读导航',
    navType: '导航类型',
    footerPrivacy: '书签与阅读进度仅保存在本机',
    closeSidebar: '关闭侧栏',
    collapseSidebar: '收起侧栏',
    expandSidebar: '展开侧栏',
    readingArea: '文档阅读区',
    pdfContent: 'PDF 文档内容',
    themeMenuTitle: '文档主题',
    themeMenuSub: '纸张与墨色',
    languageMenuTitle: '界面语言',
    languageMenuSub: '选择阅读器界面语言',
  },
  theme: {
    autoName: '跟随 VS Code',
    autoDesc: (kind: string): string => `随编辑器主题自动切换 · 当前${kind}`,
    kindDark: '深色',
    kindLight: '浅色',
    autoTag: '自动',
    buttonAria: (name: string): string => `更改文档主题，当前：${name}`,
    presets: {
      paper: { name: '素白', description: '清爽纸白 · 墨色文字' },
      sepia: { name: '羊皮纸', description: '温暖米黄 · 深棕墨色' },
      warm: { name: '晨杏', description: '柔和杏色 · 温暖耐读' },
      sage: { name: '青笺', description: '低饱和青绿 · 舒缓双眼' },
      mist: { name: '雾蓝', description: '冷静雾蓝 · 专注阅读' },
      midnight: { name: '夜读', description: '深色纸张 · 柔光文字' },
    },
  },
  zoom: {
    fitWidth: '适合宽度',
    fitPage: '适合页面',
    menuHeading: '缩放方式',
    fixedHeading: '固定比例',
    presetAria: (percent: number): string => `${percent}% 缩放，设为 ${percent}%`,
    hint: '按住 Ctrl 并滚动鼠标滚轮，可快速放大或缩小。',
    buttonAria: (label: string, percent: string): string => `缩放方式，当前${label}，实际 ${percent}`,
    buttonTitle: (percent: string): string => `缩放方式 · 实际 ${percent} · Ctrl + 滚轮可缩放`,
    buttonAriaIdle: '缩放方式',
    buttonTitleIdle: '缩放方式',
  },
  fullscreen: {
    enterLabel: '进入全屏 (F)',
    exitLabel: '退出全屏 (Esc)',
    enterToast: '已进入全屏 · 按 Esc 或 F 退出',
    exitButton: '退出全屏',
  },
  loading: {
    openingTitle: '正在打开 PDF',
    readingDetail: '正在读取文档…',
    progressRead: (loaded: string, total: string): string => `已读取 ${loaded} / ${total}`,
    layoutTitle: '正在排版页面',
    layoutProgress: (done: number, total: number): string => `正在解析版式 · ${done} / ${total}`,
    progressAria: 'PDF 加载进度',
    initError: '阅读器初始化失败。请关闭此标签页后重新打开 PDF。',
  },
  errors: {
    invalidPdf: '这个文件不是有效的 PDF，或者文件内容已经损坏。',
    missingPdf: '找不到这个 PDF 文件，它可能已被移动或删除。',
    unexpectedResponse: '读取 PDF 文件失败，请确认文件仍然存在，并且当前账户有权限访问。',
    generic: '读取文档时遇到了问题。请确认文件完整、未被其他程序占用，然后重试。',
    errorTitle: '无法打开这份 PDF',
    retry: '重试',
    chooseOther: '选择其他文件',
    pageError: '这一页暂时无法显示',
    retryPage: '重新加载此页',
  },
  password: {
    title: '这份 PDF 受密码保护',
    body: '输入文档密码后即可在本机阅读。密码不会被保存或上传。',
    label: '文档密码',
    show: '显示密码',
    hide: '隐藏密码',
    incorrect: '密码不正确，请重新输入。',
    cancel: '取消',
    submit: '解锁并阅读',
    hint: '忘记密码？PDF 的打开密码无法绕过，请向文档提供者获取。',
    required: '需要输入密码才能打开这份 PDF。',
    empty: '请输入文档密码。',
    unlocking: '正在解锁…',
    loadingTitle: '正在解锁文档',
    verifying: '正在验证密码…',
  },
  nav: {
    pageOnlyOne: '这份文档只有 1 页',
    pageRange: (total: number): string => `请输入 1–${total} 之间的页码`,
    currentPageAria: (total: number): string => `当前页，共 ${total} 页`,
    currentPageAriaIdle: '当前页',
  },
  bookmarks: {
    addButton: '收藏当前页',
    editButton: '编辑当前页书签',
    addButtonAria: '收藏当前页',
    editButtonAria: (page: number): string => `编辑第 ${page} 页的书签`,
    addedToast: (page: number): string => `已添加书签 · 第 ${page} 页`,
    renameAction: '重命名',
    alreadyToast: '当前页已有书签',
    deleteToast: (page: number): string => `已删除书签 · 第 ${page} 页`,
    undoAction: '撤销',
    cannotUndo: '无法撤销：该页已有书签',
    emptyTitleToast: '书签标题不能为空，已保留原标题',
    emptyTitle: '还没有书签',
    emptyTextHtml:
      '点击右上角的书签按钮，或按 <kbd>B</kbd> 收藏当前页。<br>你可以在侧栏中重命名书签，也可以撤销误删。',
    editInputAria: '书签标题',
    saveTitle: '保存 (Enter)',
    saveAria: '保存标题',
    saveText: '保存',
    cancelTitle: '取消 (Esc)',
    cancelAria: '取消重命名',
    cancelText: '取消',
    editHint: 'Enter 保存 · Esc 取消',
    pageUnit: '页',
    renameBookmarkAria: '重命名书签',
    deleteBookmarkAria: '删除书签',
    toggleAdd: '添加书签 (B)',
    toggleRemove: '移除当前页书签 (B)',
    date: {
      justNow: '刚刚收藏',
      minutesAgo: (count: number): string => `${count} 分钟前收藏`,
      today: (clock: string): string => `今天 ${clock} 收藏`,
      yesterday: (clock: string): string => `昨天 ${clock} 收藏`,
      monthDay: (month: number, day: number): string => `${month}月${day}日收藏`,
      yearMonthDay: (year: number, month: number, day: number): string => `${year}年${month}月${day}日收藏`,
    },
  },
  outline: {
    generate: '一键生成目录',
    regenerate: '重新生成目录',
    generating: '正在生成目录…',
    generateTitle: '自动识别文档中的标题，一键生成可点击跳转的目录',
    regenerateTitle: '重新分析文档标题并更新生成目录',
    generatingTitle: '正在分析文档标题…',
    generateAria: '一键生成目录',
    regenerateAria: '重新生成目录',
    clear: '清除目录',
    restoreBuiltin: '恢复内置目录',
    clearTitle: '清除生成的目录',
    restoreTitle: '清除生成的目录，恢复 PDF 内置目录',
    progressInitial: '正在生成目录…',
    progressOrganizing: '正在整理标题层级…',
    progressAnalyzing: (percent: number): string => `正在分析文档标题 · ${percent}%`,
    summaryIntelligent: (count: number, source: string): string => `智能生成目录 · ${count} 个条目 · ${source}`,
    summaryBuiltin: (count: number): string => `文档目录 · ${count} 个条目`,
    localOnlyTitle: '目录在本地生成，并仅保存在这台电脑上',
    sourceHeadings: '按标题识别',
    sourceBookmarks: '由书签整理',
    sourcePages: '按页面标题整理',
    toastSourceHeadings: '按标题生成',
    toastSourceBookmarks: '由书签整理',
    toastSourcePages: '按页面标题整理',
    skeletonReading: '正在读取文档目录',
    skeletonGenerating: '正在生成目录',
    errorTitle: '目录读取失败',
    errorTextHtml: '这份文档的内置目录暂时无法读取。<br>可以点击上方「一键生成目录」，或继续使用书签。',
    emptyTitle: '没有内置目录',
    emptyTextHtml: '点击上方「一键生成目录」，自动识别文档中的标题。<br>也可以先在「书签」中收藏你关心的页面。',
    entryTitle: (title: string, page: number): string => `${title} · 第 ${page} 页`,
    generatedToast: (count: number, source: string): string => `已生成目录 · ${count} 个条目（${source}）`,
    failedToast: '生成目录失败，请重试',
    noTextToast: '未识别到可生成目录的文字，可先为页面添加书签',
    clearedBuiltinToast: '已清除生成目录，恢复内置目录',
    clearedToast: '已清除生成目录',
  },
  toast: {
    dismiss: '关闭通知',
  },
  language: {
    followSystem: '跟随系统',
    buttonAria: (name: string): string => `更改界面语言，当前：${name}`,
    switched: (name: string): string => `界面语言已切换为 ${name}`,
  },
  fatal: {
    title: 'Honhsi PDF 启动失败',
    note: '请关闭此标签页后重试。如果问题持续出现，请查看“Honhsi PDF”输出面板。',
  },
  host: {
    actionFailed: (action: string): string => `Honhsi PDF：${action}失败，请重试。`,
    saveTheme: '保存文档主题',
    saveLanguage: '保存界面语言',
    openLink: '打开链接',
    handleRequest: '处理阅读器请求',
    openLinkWarning: 'Honhsi PDF：无法在外部应用中打开这个链接。',
    openDialogTitle: '选择要阅读的 PDF',
    openDialogLabel: '打开阅读',
    pdfFilter: 'PDF 文档',
    openFileFailed: 'Honhsi PDF：无法打开所选文件。',
  },
};

export type Messages = typeof zhCN;

const zhTW: Messages = {
  pageStatus: (page, total) => `第 ${page} 頁，共 ${total} 頁`,
  pageFallback: (page) => `第 ${page} 頁`,
  jumpToPage: (page) => `跳轉到第 ${page} 頁`,
  openExternalLabel: (url) => `開啟外部連結：${url}`,
  links: {
    firstPage: '前往第一頁',
    lastPage: '前往最後一頁',
    nextPage: '前往下一頁',
    prevPage: '前往上一頁',
  },
  unnamedChapter: '未命名章節',
  shell: {
    openingDoc: '正在開啟…',
    readingControls: '閱讀控制',
    pageNav: '翻頁',
    prevPage: '上一頁',
    prevPageTitle: '上一頁 (Alt + ←)',
    currentPage: '目前頁面',
    nextPage: '下一頁',
    nextPageTitle: '下一頁 (Alt + →)',
    zoomControls: '縮放',
    zoomOut: '縮小',
    zoomIn: '放大',
    zoomMenu: '縮放方式',
    tabBookmarks: '書籤',
    tabOutline: '目錄',
    readingNav: '閱讀導覽',
    navType: '導覽類型',
    footerPrivacy: '書籤與閱讀進度僅儲存在本機',
    closeSidebar: '關閉側欄',
    collapseSidebar: '收合側欄',
    expandSidebar: '展開側欄',
    readingArea: '文件閱讀區',
    pdfContent: 'PDF 文件內容',
    themeMenuTitle: '文件主題',
    themeMenuSub: '紙張與墨色',
    languageMenuTitle: '介面語言',
    languageMenuSub: '選擇閱讀器介面語言',
  },
  theme: {
    autoName: '跟隨 VS Code',
    autoDesc: (kind) => `隨編輯器主題自動切換 · 目前${kind}`,
    kindDark: '深色',
    kindLight: '淺色',
    autoTag: '自動',
    buttonAria: (name) => `變更文件主題，目前：${name}`,
    presets: {
      paper: { name: '素白', description: '清爽紙白 · 墨色文字' },
      sepia: { name: '羊皮紙', description: '溫暖米黃 · 深棕墨色' },
      warm: { name: '晨杏', description: '柔和杏色 · 溫暖耐讀' },
      sage: { name: '青箋', description: '低飽和青綠 · 舒緩雙眼' },
      mist: { name: '霧藍', description: '冷靜霧藍 · 專注閱讀' },
      midnight: { name: '夜讀', description: '深色紙張 · 柔光文字' },
    },
  },
  zoom: {
    fitWidth: '適合寬度',
    fitPage: '適合頁面',
    menuHeading: '縮放方式',
    fixedHeading: '固定比例',
    presetAria: (percent) => `${percent}% 縮放，設為 ${percent}%`,
    hint: '按住 Ctrl 並滾動滑鼠滾輪，即可快速放大或縮小。',
    buttonAria: (label, percent) => `縮放方式，目前${label}，實際 ${percent}`,
    buttonTitle: (percent) => `縮放方式 · 實際 ${percent} · Ctrl + 滾輪可縮放`,
    buttonAriaIdle: '縮放方式',
    buttonTitleIdle: '縮放方式',
  },
  fullscreen: {
    enterLabel: '進入全螢幕 (F)',
    exitLabel: '退出全螢幕 (Esc)',
    enterToast: '已進入全螢幕 · 按 Esc 或 F 退出',
    exitButton: '退出全螢幕',
  },
  loading: {
    openingTitle: '正在開啟 PDF',
    readingDetail: '正在讀取文件…',
    progressRead: (loaded, total) => `已讀取 ${loaded} / ${total}`,
    layoutTitle: '正在排版頁面',
    layoutProgress: (done, total) => `正在解析版面 · ${done} / ${total}`,
    progressAria: 'PDF 載入進度',
    initError: '閱讀器初始化失敗。請關閉此分頁後重新開啟 PDF。',
  },
  errors: {
    invalidPdf: '這個檔案不是有效的 PDF，或檔案內容已損毀。',
    missingPdf: '找不到這個 PDF 檔案，它可能已被移動或刪除。',
    unexpectedResponse: '讀取 PDF 檔案失敗，請確認檔案仍然存在，且目前帳戶有權限存取。',
    generic: '讀取文件時發生問題。請確認檔案完整、未被其他程式占用，然後重試。',
    errorTitle: '無法開啟這份 PDF',
    retry: '重試',
    chooseOther: '選擇其他檔案',
    pageError: '這一頁暫時無法顯示',
    retryPage: '重新載入此頁',
  },
  password: {
    title: '這份 PDF 受密碼保護',
    body: '輸入文件密碼後即可在本機閱讀。密碼不會被儲存或上傳。',
    label: '文件密碼',
    show: '顯示密碼',
    hide: '隱藏密碼',
    incorrect: '密碼不正確，請重新輸入。',
    cancel: '取消',
    submit: '解鎖並閱讀',
    hint: '忘記密碼？PDF 的開啟密碼無法繞過，請向文件提供者取得。',
    required: '需要輸入密碼才能開啟這份 PDF。',
    empty: '請輸入文件密碼。',
    unlocking: '正在解鎖…',
    loadingTitle: '正在解鎖文件',
    verifying: '正在驗證密碼…',
  },
  nav: {
    pageOnlyOne: '這份文件只有 1 頁',
    pageRange: (total) => `請輸入 1–${total} 之間的頁碼`,
    currentPageAria: (total) => `目前頁面，共 ${total} 頁`,
    currentPageAriaIdle: '目前頁面',
  },
  bookmarks: {
    addButton: '收藏目前頁面',
    editButton: '編輯目前頁面書籤',
    addButtonAria: '收藏目前頁面',
    editButtonAria: (page) => `編輯第 ${page} 頁的書籤`,
    addedToast: (page) => `已新增書籤 · 第 ${page} 頁`,
    renameAction: '重新命名',
    alreadyToast: '目前頁面已有書籤',
    deleteToast: (page) => `已刪除書籤 · 第 ${page} 頁`,
    undoAction: '復原',
    cannotUndo: '無法復原：該頁已有書籤',
    emptyTitleToast: '書籤標題不能為空，已保留原標題',
    emptyTitle: '還沒有書籤',
    emptyTextHtml:
      '點擊右上角的書籤按鈕，或按 <kbd>B</kbd> 收藏目前頁面。<br>你可以在側欄中重新命名書籤，也可以復原誤刪。',
    editInputAria: '書籤標題',
    saveTitle: '儲存 (Enter)',
    saveAria: '儲存標題',
    saveText: '儲存',
    cancelTitle: '取消 (Esc)',
    cancelAria: '取消重新命名',
    cancelText: '取消',
    editHint: 'Enter 儲存 · Esc 取消',
    pageUnit: '頁',
    renameBookmarkAria: '重新命名書籤',
    deleteBookmarkAria: '刪除書籤',
    toggleAdd: '新增書籤 (B)',
    toggleRemove: '移除目前頁面書籤 (B)',
    date: {
      justNow: '剛剛收藏',
      minutesAgo: (count) => `${count} 分鐘前收藏`,
      today: (clock) => `今天 ${clock} 收藏`,
      yesterday: (clock) => `昨天 ${clock} 收藏`,
      monthDay: (month, day) => `${month}月${day}日收藏`,
      yearMonthDay: (year, month, day) => `${year}年${month}月${day}日收藏`,
    },
  },
  outline: {
    generate: '一鍵產生目錄',
    regenerate: '重新產生目錄',
    generating: '正在產生目錄…',
    generateTitle: '自動辨識文件中的標題，一鍵產生可點擊跳轉的目錄',
    regenerateTitle: '重新分析文件標題並更新產生目錄',
    generatingTitle: '正在分析文件標題…',
    generateAria: '一鍵產生目錄',
    regenerateAria: '重新產生目錄',
    clear: '清除目錄',
    restoreBuiltin: '還原內建目錄',
    clearTitle: '清除產生的目錄',
    restoreTitle: '清除產生的目錄，還原 PDF 內建目錄',
    progressInitial: '正在產生目錄…',
    progressOrganizing: '正在整理標題層級…',
    progressAnalyzing: (percent) => `正在分析文件標題 · ${percent}%`,
    summaryIntelligent: (count, source) => `智慧產生目錄 · ${count} 個項目 · ${source}`,
    summaryBuiltin: (count) => `文件目錄 · ${count} 個項目`,
    localOnlyTitle: '目錄在本機產生，並僅儲存在這台電腦上',
    sourceHeadings: '依標題辨識',
    sourceBookmarks: '由書籤整理',
    sourcePages: '依頁面標題整理',
    toastSourceHeadings: '依標題產生',
    toastSourceBookmarks: '由書籤整理',
    toastSourcePages: '依頁面標題整理',
    skeletonReading: '正在讀取文件目錄',
    skeletonGenerating: '正在產生目錄',
    errorTitle: '目錄讀取失敗',
    errorTextHtml: '這份文件的內建目錄暫時無法讀取。<br>可以點擊上方的「一鍵產生目錄」，或繼續使用書籤。',
    emptyTitle: '沒有內建目錄',
    emptyTextHtml: '點擊上方的「一鍵產生目錄」，自動辨識文件中的標題。<br>也可以先在「書籤」中收藏你關心的頁面。',
    entryTitle: (title, page) => `${title} · 第 ${page} 頁`,
    generatedToast: (count, source) => `已產生目錄 · ${count} 個項目（${source}）`,
    failedToast: '產生目錄失敗，請重試',
    noTextToast: '未辨識到可產生目錄的文字，可先為頁面新增書籤',
    clearedBuiltinToast: '已清除產生目錄，還原內建目錄',
    clearedToast: '已清除產生目錄',
  },
  toast: {
    dismiss: '關閉通知',
  },
  language: {
    followSystem: '跟隨系統',
    buttonAria: (name) => `變更介面語言，目前：${name}`,
    switched: (name) => `介面語言已切換為 ${name}`,
  },
  fatal: {
    title: 'Honhsi PDF 啟動失敗',
    note: '請關閉此分頁後重試。如果問題持續發生，請查看「Honhsi PDF」輸出面板。',
  },
  host: {
    actionFailed: (action) => `Honhsi PDF：${action}失敗，請重試。`,
    saveTheme: '儲存文件主題',
    saveLanguage: '儲存介面語言',
    openLink: '開啟連結',
    handleRequest: '處理閱讀器請求',
    openLinkWarning: 'Honhsi PDF：無法在外部應用程式中開啟這個連結。',
    openDialogTitle: '選擇要閱讀的 PDF',
    openDialogLabel: '開啟閱讀',
    pdfFilter: 'PDF 文件',
    openFileFailed: 'Honhsi PDF：無法開啟所選檔案。',
  },
};

const en: Messages = {
  pageStatus: (page, total) => `Page ${page} of ${total}`,
  pageFallback: (page) => `Page ${page}`,
  jumpToPage: (page) => `Go to page ${page}`,
  openExternalLabel: (url) => `Open external link: ${url}`,
  links: {
    firstPage: 'Go to the first page',
    lastPage: 'Go to the last page',
    nextPage: 'Go to the next page',
    prevPage: 'Go to the previous page',
  },
  unnamedChapter: 'Untitled section',
  shell: {
    openingDoc: 'Opening…',
    readingControls: 'Reading controls',
    pageNav: 'Page navigation',
    prevPage: 'Previous page',
    prevPageTitle: 'Previous page (Alt + ←)',
    currentPage: 'Current page',
    nextPage: 'Next page',
    nextPageTitle: 'Next page (Alt + →)',
    zoomControls: 'Zoom',
    zoomOut: 'Zoom out',
    zoomIn: 'Zoom in',
    zoomMenu: 'Zoom mode',
    tabBookmarks: 'Bookmarks',
    tabOutline: 'Contents',
    readingNav: 'Reading navigation',
    navType: 'Navigation type',
    footerPrivacy: 'Bookmarks and reading progress stay on this device',
    closeSidebar: 'Close sidebar',
    collapseSidebar: 'Collapse sidebar',
    expandSidebar: 'Expand sidebar',
    readingArea: 'Document reading area',
    pdfContent: 'PDF document content',
    themeMenuTitle: 'Document theme',
    themeMenuSub: 'Paper and ink',
    languageMenuTitle: 'Interface language',
    languageMenuSub: 'Choose the reader language',
  },
  theme: {
    autoName: 'Follow VS Code',
    autoDesc: (kind) => `Adapts to the editor theme · currently ${kind}`,
    kindDark: 'dark',
    kindLight: 'light',
    autoTag: 'Auto',
    buttonAria: (name) => `Change document theme, current: ${name}`,
    presets: {
      paper: { name: 'Paper', description: 'Crisp paper white · ink-dark text' },
      sepia: { name: 'Sepia', description: 'Warm cream · deep brown ink' },
      warm: { name: 'Apricot', description: 'Soft apricot · gentle on the eyes' },
      sage: { name: 'Sage', description: 'Muted sage green · easy on the eyes' },
      mist: { name: 'Mist', description: 'Calm mist blue · focused reading' },
      midnight: { name: 'Midnight', description: 'Dark paper · soft light text' },
    },
  },
  zoom: {
    fitWidth: 'Fit width',
    fitPage: 'Fit page',
    menuHeading: 'Zoom mode',
    fixedHeading: 'Fixed zoom',
    presetAria: (percent) => `${percent}% zoom, set to ${percent}%`,
    hint: 'Hold Ctrl and scroll the mouse wheel to zoom in or out quickly.',
    buttonAria: (label, percent) => `Zoom mode, current ${label}, actual ${percent}`,
    buttonTitle: (percent) => `Zoom mode · actual ${percent} · Ctrl + wheel to zoom`,
    buttonAriaIdle: 'Zoom mode',
    buttonTitleIdle: 'Zoom mode',
  },
  fullscreen: {
    enterLabel: 'Enter fullscreen (F)',
    exitLabel: 'Exit fullscreen (Esc)',
    enterToast: 'Fullscreen on · press Esc or F to exit',
    exitButton: 'Exit fullscreen',
  },
  loading: {
    openingTitle: 'Opening PDF',
    readingDetail: 'Reading document…',
    progressRead: (loaded, total) => `Loaded ${loaded} / ${total}`,
    layoutTitle: 'Laying out pages',
    layoutProgress: (done, total) => `Analyzing layout · ${done} / ${total}`,
    progressAria: 'PDF loading progress',
    initError: 'The reader failed to start. Close this tab and reopen the PDF.',
  },
  errors: {
    invalidPdf: 'This file is not a valid PDF, or its contents are damaged.',
    missingPdf: 'This PDF could not be found. It may have been moved or deleted.',
    unexpectedResponse: 'The PDF could not be read. Make sure the file exists and the current account can access it.',
    generic: 'Something went wrong while reading this document. Make sure the file is complete and not in use by another program, then try again.',
    errorTitle: 'Cannot open this PDF',
    retry: 'Retry',
    chooseOther: 'Choose another file',
    pageError: 'This page cannot be displayed right now',
    retryPage: 'Reload this page',
  },
  password: {
    title: 'This PDF is password-protected',
    body: 'Enter the document password to read it on this device. The password is never saved or uploaded.',
    label: 'Document password',
    show: 'Show password',
    hide: 'Hide password',
    incorrect: 'Incorrect password. Please try again.',
    cancel: 'Cancel',
    submit: 'Unlock and read',
    hint: 'Forgot the password? A PDF open password cannot be bypassed; ask the document provider for it.',
    required: 'A password is required to open this PDF.',
    empty: 'Enter the document password.',
    unlocking: 'Unlocking…',
    loadingTitle: 'Unlocking document',
    verifying: 'Verifying password…',
  },
  nav: {
    pageOnlyOne: 'This document has only one page',
    pageRange: (total) => `Enter a page number between 1 and ${total}`,
    currentPageAria: (total) => `Current page, ${total} pages in total`,
    currentPageAriaIdle: 'Current page',
  },
  bookmarks: {
    addButton: 'Bookmark this page',
    editButton: 'Edit bookmark on this page',
    addButtonAria: 'Bookmark this page',
    editButtonAria: (page) => `Edit the bookmark on page ${page}`,
    addedToast: (page) => `Bookmark added · page ${page}`,
    renameAction: 'Rename',
    alreadyToast: 'This page already has a bookmark',
    deleteToast: (page) => `Bookmark removed · page ${page}`,
    undoAction: 'Undo',
    cannotUndo: 'Cannot undo: this page already has a bookmark',
    emptyTitleToast: 'A bookmark title cannot be empty. The original title was kept',
    emptyTitle: 'No bookmarks yet',
    emptyTextHtml:
      'Click the bookmark button at the top right, or press <kbd>B</kbd>, to bookmark this page.<br>You can rename bookmarks in the sidebar and undo accidental deletions.',
    editInputAria: 'Bookmark title',
    saveTitle: 'Save (Enter)',
    saveAria: 'Save title',
    saveText: 'Save',
    cancelTitle: 'Cancel (Esc)',
    cancelAria: 'Cancel rename',
    cancelText: 'Cancel',
    editHint: 'Enter to save · Esc to cancel',
    pageUnit: 'p.',
    renameBookmarkAria: 'Rename bookmark',
    deleteBookmarkAria: 'Delete bookmark',
    toggleAdd: 'Add bookmark (B)',
    toggleRemove: 'Remove bookmark from this page (B)',
    date: {
      justNow: 'Saved just now',
      minutesAgo: (count) => `Saved ${count} min ago`,
      today: (clock) => `Saved today at ${clock}`,
      yesterday: (clock) => `Saved yesterday at ${clock}`,
      monthDay: (month, day) => `Saved on ${month}/${day}`,
      yearMonthDay: (year, month, day) => `Saved on ${year}/${month}/${day}`,
    },
  },
  outline: {
    generate: 'Generate contents',
    regenerate: 'Regenerate contents',
    generating: 'Generating contents…',
    generateTitle: 'Detect headings automatically and generate a clickable table of contents',
    regenerateTitle: 'Analyze the document headings again and update the generated contents',
    generatingTitle: 'Analyzing document headings…',
    generateAria: 'Generate contents',
    regenerateAria: 'Regenerate contents',
    clear: 'Clear contents',
    restoreBuiltin: 'Restore built-in outline',
    clearTitle: 'Clear the generated table of contents',
    restoreTitle: 'Clear the generated contents and restore the PDF outline',
    progressInitial: 'Generating contents…',
    progressOrganizing: 'Organizing heading levels…',
    progressAnalyzing: (percent) => `Analyzing document headings · ${percent}%`,
    summaryIntelligent: (count, source) => `Generated contents · ${count} entries · ${source}`,
    summaryBuiltin: (count) => `Document outline · ${count} entries`,
    localOnlyTitle: 'Generated locally and stored only on this computer',
    sourceHeadings: 'from heading sizes',
    sourceBookmarks: 'from bookmarks',
    sourcePages: 'from page titles',
    toastSourceHeadings: 'from headings',
    toastSourceBookmarks: 'from bookmarks',
    toastSourcePages: 'from page titles',
    skeletonReading: 'Reading document outline',
    skeletonGenerating: 'Generating contents',
    errorTitle: 'Could not read the outline',
    errorTextHtml:
      'The built-in outline of this document cannot be read right now.<br>Click “Generate contents” above or keep using bookmarks.',
    emptyTitle: 'No built-in outline',
    emptyTextHtml:
      'Click “Generate contents” above to detect the headings in this document automatically.<br>You can also bookmark pages in “Bookmarks” first.',
    entryTitle: (title, page) => `${title} · page ${page}`,
    generatedToast: (count, source) => `Contents generated · ${count} entries (${source})`,
    failedToast: 'Could not generate the contents. Please try again',
    noTextToast: 'No text was found to generate contents from. Try bookmarking pages first',
    clearedBuiltinToast: 'Generated contents cleared. Built-in outline restored',
    clearedToast: 'Generated contents cleared',
  },
  toast: {
    dismiss: 'Dismiss notification',
  },
  language: {
    followSystem: 'Follow system',
    buttonAria: (name) => `Change interface language, current: ${name}`,
    switched: (name) => `Interface language switched to ${name}`,
  },
  fatal: {
    title: 'Honhsi PDF failed to start',
    note: 'Close this tab and try again. If the problem persists, check the “Honhsi PDF” output panel.',
  },
  host: {
    actionFailed: (action) => `Honhsi PDF: ${action} failed. Please try again.`,
    saveTheme: 'Saving the document theme',
    saveLanguage: 'Saving the interface language',
    openLink: 'Opening the link',
    handleRequest: 'Handling the reader request',
    openLinkWarning: 'Honhsi PDF: this link could not be opened in an external application.',
    openDialogTitle: 'Choose a PDF to read',
    openDialogLabel: 'Open and read',
    pdfFilter: 'PDF documents',
    openFileFailed: 'Honhsi PDF: the selected file could not be opened.',
  },
};

const ko: Messages = {
  pageStatus: (page, total) => `${total}페이지 중 ${page}페이지`,
  pageFallback: (page) => `${page}페이지`,
  jumpToPage: (page) => `${page}페이지로 이동`,
  openExternalLabel: (url) => `외부 링크 열기: ${url}`,
  links: {
    firstPage: '첫 페이지로 이동',
    lastPage: '마지막 페이지로 이동',
    nextPage: '다음 페이지로 이동',
    prevPage: '이전 페이지로 이동',
  },
  unnamedChapter: '제목 없는 섹션',
  shell: {
    openingDoc: '여는 중…',
    readingControls: '읽기 컨트롤',
    pageNav: '페이지 이동',
    prevPage: '이전 페이지',
    prevPageTitle: '이전 페이지 (Alt + ←)',
    currentPage: '현재 페이지',
    nextPage: '다음 페이지',
    nextPageTitle: '다음 페이지 (Alt + →)',
    zoomControls: '확대/축소',
    zoomOut: '축소',
    zoomIn: '확대',
    zoomMenu: '확대/축소 방식',
    tabBookmarks: '책갈피',
    tabOutline: '목차',
    readingNav: '읽기 탐색',
    navType: '탐색 유형',
    footerPrivacy: '책갈피와 읽기 진행률은 이 기기에만 저장됩니다',
    closeSidebar: '사이드바 닫기',
    collapseSidebar: '사이드바 접기',
    expandSidebar: '사이드바 펼치기',
    readingArea: '문서 읽기 영역',
    pdfContent: 'PDF 문서 내용',
    themeMenuTitle: '문서 테마',
    themeMenuSub: '종이와 잉크',
    languageMenuTitle: '인터페이스 언어',
    languageMenuSub: '리더 언어 선택',
  },
  theme: {
    autoName: 'VS Code 따르기',
    autoDesc: (kind) => `편집기 테마에 맞춰 자동 전환 · 현재 ${kind}`,
    kindDark: '다크',
    kindLight: '라이트',
    autoTag: '자동',
    buttonAria: (name) => `문서 테마 변경, 현재: ${name}`,
    presets: {
      paper: { name: '종이', description: '깔끔한 종이색 · 먹빛 글자' },
      sepia: { name: '세피아', description: '따뜻한 미색 · 짙은 갈색 잉크' },
      warm: { name: '살구', description: '부드러운 살구색 · 편안한 가독성' },
      sage: { name: '세이지', description: '은은한 청록색 · 편안한 눈' },
      mist: { name: '미스트', description: '차분한 안개빛 파랑 · 집중 독서' },
      midnight: { name: '미드나이트', description: '어두운 종이 · 부드러운 글자' },
    },
  },
  zoom: {
    fitWidth: '너비에 맞추기',
    fitPage: '페이지에 맞추기',
    menuHeading: '확대/축소 방식',
    fixedHeading: '고정 배율',
    presetAria: (percent) => `${percent}% 배율, ${percent}%로 설정`,
    hint: 'Ctrl 키를 누른 채 마우스 휠을 굴리면 빠르게 확대/축소할 수 있습니다.',
    buttonAria: (label, percent) => `확대/축소 방식, 현재 ${label}, 실제 ${percent}`,
    buttonTitle: (percent) => `확대/축소 방식 · 실제 ${percent} · Ctrl + 휠로 확대/축소`,
    buttonAriaIdle: '확대/축소 방식',
    buttonTitleIdle: '확대/축소 방식',
  },
  fullscreen: {
    enterLabel: '전체 화면 (F)',
    exitLabel: '전체 화면 종료 (Esc)',
    enterToast: '전체 화면으로 전환했습니다 · Esc 또는 F로 종료',
    exitButton: '전체 화면 종료',
  },
  loading: {
    openingTitle: 'PDF 여는 중',
    readingDetail: '문서를 읽는 중…',
    progressRead: (loaded, total) => `읽음 ${loaded} / ${total}`,
    layoutTitle: '페이지 배치 중',
    layoutProgress: (done, total) => `레이아웃 분석 중 · ${done} / ${total}`,
    progressAria: 'PDF 로드 진행률',
    initError: '리더 초기화에 실패했습니다. 이 탭을 닫았다가 PDF를 다시 열어 주세요.',
  },
  errors: {
    invalidPdf: '유효한 PDF가 아니거나 파일이 손상되었습니다.',
    missingPdf: 'PDF 파일을 찾을 수 없습니다. 이동되었거나 삭제되었을 수 있습니다.',
    unexpectedResponse: 'PDF 파일을 읽지 못했습니다. 파일이 존재하고 현재 계정에 접근 권한이 있는지 확인하세요.',
    generic: '문서를 읽는 중 문제가 발생했습니다. 파일이 온전하고 다른 프로그램에서 사용 중이 아닌지 확인한 뒤 다시 시도하세요.',
    errorTitle: '이 PDF를 열 수 없습니다',
    retry: '다시 시도',
    chooseOther: '다른 파일 선택',
    pageError: '이 페이지를 표시할 수 없습니다',
    retryPage: '이 페이지 다시 로드',
  },
  password: {
    title: '이 PDF는 비밀번호로 보호되어 있습니다',
    body: '문서 비밀번호를 입력하면 이 기기에서 바로 읽을 수 있습니다. 비밀번호는 저장되거나 업로드되지 않습니다.',
    label: '문서 비밀번호',
    show: '비밀번호 표시',
    hide: '비밀번호 숨기기',
    incorrect: '비밀번호가 올바르지 않습니다. 다시 입력하세요.',
    cancel: '취소',
    submit: '잠금 해제 후 읽기',
    hint: '비밀번호를 잊으셨나요? PDF 열기 비밀번호는 우회할 수 없으니 문서 제공자에게 문의하세요.',
    required: '이 PDF를 열려면 비밀번호를 입력해야 합니다.',
    empty: '문서 비밀번호를 입력하세요.',
    unlocking: '잠금 해제 중…',
    loadingTitle: '문서 잠금 해제 중',
    verifying: '비밀번호를 확인하는 중…',
  },
  nav: {
    pageOnlyOne: '이 문서는 1페이지뿐입니다',
    pageRange: (total) => `1–${total} 사이의 페이지 번호를 입력하세요`,
    currentPageAria: (total) => `현재 페이지, 전체 ${total}페이지`,
    currentPageAriaIdle: '현재 페이지',
  },
  bookmarks: {
    addButton: '현재 페이지 저장',
    editButton: '현재 페이지 책갈피 편집',
    addButtonAria: '현재 페이지 저장',
    editButtonAria: (page) => `${page}페이지 책갈피 편집`,
    addedToast: (page) => `책갈피 추가됨 · ${page}페이지`,
    renameAction: '이름 변경',
    alreadyToast: '현재 페이지에 이미 책갈피가 있습니다',
    deleteToast: (page) => `책갈피 삭제됨 · ${page}페이지`,
    undoAction: '실행 취소',
    cannotUndo: '실행 취소할 수 없음: 이 페이지에 이미 책갈피가 있습니다',
    emptyTitleToast: '책갈피 제목은 비워 둘 수 없어 원래 제목을 유지했습니다',
    emptyTitle: '아직 책갈피가 없습니다',
    emptyTextHtml:
      '오른쪽 위의 책갈피 버튼을 클릭하거나 <kbd>B</kbd>를 눌러 현재 페이지를 저장하세요.<br>사이드바에서 책갈피 이름을 바꾸거나 실수로 삭제한 항목을 되돌릴 수 있습니다.',
    editInputAria: '책갈피 제목',
    saveTitle: '저장 (Enter)',
    saveAria: '제목 저장',
    saveText: '저장',
    cancelTitle: '취소 (Esc)',
    cancelAria: '이름 변경 취소',
    cancelText: '취소',
    editHint: 'Enter 저장 · Esc 취소',
    pageUnit: '쪽',
    renameBookmarkAria: '책갈피 이름 변경',
    deleteBookmarkAria: '책갈피 삭제',
    toggleAdd: '책갈피 추가 (B)',
    toggleRemove: '현재 페이지 책갈피 제거 (B)',
    date: {
      justNow: '방금 저장함',
      minutesAgo: (count) => `${count}분 전 저장`,
      today: (clock) => `오늘 ${clock} 저장`,
      yesterday: (clock) => `어제 ${clock} 저장`,
      monthDay: (month, day) => `${month}월 ${day}일 저장`,
      yearMonthDay: (year, month, day) => `${year}년 ${month}월 ${day}일 저장`,
    },
  },
  outline: {
    generate: '한 번에 목차 생성',
    regenerate: '목차 다시 생성',
    generating: '목차 생성 중…',
    generateTitle: '문서의 제목을 자동으로 인식해 클릭하면 이동하는 목차를 만듭니다',
    regenerateTitle: '문서 제목을 다시 분석해 생성된 목차를 갱신합니다',
    generatingTitle: '문서 제목 분석 중…',
    generateAria: '한 번에 목차 생성',
    regenerateAria: '목차 다시 생성',
    clear: '목차 지우기',
    restoreBuiltin: '기본 목차 복원',
    clearTitle: '생성된 목차 지우기',
    restoreTitle: '생성된 목차를 지우고 PDF 기본 목차 복원',
    progressInitial: '목차 생성 중…',
    progressOrganizing: '제목 계층 정리 중…',
    progressAnalyzing: (percent) => `문서 제목 분석 중 · ${percent}%`,
    summaryIntelligent: (count, source) => `스마트 생성 목차 · ${count}개 항목 · ${source}`,
    summaryBuiltin: (count) => `문서 목차 · ${count}개 항목`,
    localOnlyTitle: '목차는 로컬에서 생성되며 이 컴퓨터에만 저장됩니다',
    sourceHeadings: '제목 기준 인식',
    sourceBookmarks: '책갈피에서 정리',
    sourcePages: '페이지 제목 기준 정리',
    toastSourceHeadings: '제목 기준 생성',
    toastSourceBookmarks: '책갈피에서 정리',
    toastSourcePages: '페이지 제목 기준 정리',
    skeletonReading: '문서 목차를 읽는 중',
    skeletonGenerating: '목차 생성 중',
    errorTitle: '목차를 읽지 못했습니다',
    errorTextHtml:
      '이 문서의 기본 목차를 일시적으로 읽을 수 없습니다.<br>위의 「한 번에 목차 생성」을 클릭하거나 책갈피를 계속 사용할 수 있습니다.',
    emptyTitle: '기본 목차 없음',
    emptyTextHtml:
      '위의 「한 번에 목차 생성」을 클릭하면 문서의 제목을 자동으로 인식합니다.<br>먼저 「책갈피」에서 원하는 페이지를 저장할 수도 있습니다.',
    entryTitle: (title, page) => `${title} · ${page}페이지`,
    generatedToast: (count, source) => `목차 생성 완료 · ${count}개 항목 (${source})`,
    failedToast: '목차 생성에 실패했습니다. 다시 시도하세요',
    noTextToast: '목차를 만들 수 있는 텍스트를 찾지 못했습니다. 먼저 페이지에 책갈피를 추가해 보세요',
    clearedBuiltinToast: '생성된 목차를 지우고 기본 목차를 복원했습니다',
    clearedToast: '생성된 목차를 지웠습니다',
  },
  toast: {
    dismiss: '알림 닫기',
  },
  language: {
    followSystem: '시스템 설정 따르기',
    buttonAria: (name) => `인터페이스 언어 변경, 현재: ${name}`,
    switched: (name) => `인터페이스 언어를 변경했습니다: ${name}`,
  },
  fatal: {
    title: 'Honhsi PDF 시작 실패',
    note: '이 탭을 닫고 다시 시도하세요. 문제가 계속되면 “Honhsi PDF” 출력 패널을 확인하세요.',
  },
  host: {
    actionFailed: (action) => `Honhsi PDF: ${action}에 실패했습니다. 다시 시도하세요.`,
    saveTheme: '문서 테마 저장',
    saveLanguage: '인터페이스 언어 저장',
    openLink: '링크 열기',
    handleRequest: '리더 요청 처리',
    openLinkWarning: 'Honhsi PDF: 외부 앱에서 이 링크를 열 수 없습니다.',
    openDialogTitle: '읽을 PDF 선택',
    openDialogLabel: '열어서 읽기',
    pdfFilter: 'PDF 문서',
    openFileFailed: 'Honhsi PDF: 선택한 파일을 열 수 없습니다.',
  },
};

const ja: Messages = {
  pageStatus: (page, total) => `${total}ページ中 ${page}ページ`,
  pageFallback: (page) => `${page}ページ`,
  jumpToPage: (page) => `${page}ページへ移動`,
  openExternalLabel: (url) => `外部リンクを開く：${url}`,
  links: {
    firstPage: '最初のページへ移動',
    lastPage: '最後のページへ移動',
    nextPage: '次のページへ移動',
    prevPage: '前のページへ移動',
  },
  unnamedChapter: '無題のセクション',
  shell: {
    openingDoc: '開いています…',
    readingControls: '閲覧コントロール',
    pageNav: 'ページ移動',
    prevPage: '前のページ',
    prevPageTitle: '前のページ (Alt + ←)',
    currentPage: '現在のページ',
    nextPage: '次のページ',
    nextPageTitle: '次のページ (Alt + →)',
    zoomControls: 'ズーム',
    zoomOut: '縮小',
    zoomIn: '拡大',
    zoomMenu: 'ズーム方法',
    tabBookmarks: 'ブックマーク',
    tabOutline: '目次',
    readingNav: '閲覧ナビゲーション',
    navType: 'ナビゲーションの種類',
    footerPrivacy: 'ブックマークと読書位置はこの端末にのみ保存されます',
    closeSidebar: 'サイドバーを閉じる',
    collapseSidebar: 'サイドバーを折りたたむ',
    expandSidebar: 'サイドバーを展開',
    readingArea: 'ドキュメント閲覧エリア',
    pdfContent: 'PDF ドキュメントの内容',
    themeMenuTitle: 'ドキュメントテーマ',
    themeMenuSub: '紙の色とインク',
    languageMenuTitle: '表示言語',
    languageMenuSub: 'リーダーの表示言語を選択',
  },
  theme: {
    autoName: 'VS Code に合わせる',
    autoDesc: (kind) => `エディターテーマに合わせて自動切替 · 現在は${kind}`,
    kindDark: 'ダーク',
    kindLight: 'ライト',
    autoTag: '自動',
    buttonAria: (name) => `ドキュメントテーマを変更、現在：${name}`,
    presets: {
      paper: { name: '素白', description: 'すっきりした紙白 · 墨色の文字' },
      sepia: { name: '羊皮紙', description: '温かな生成り · 濃茶のインク' },
      warm: { name: '朝杏', description: 'やわらかな杏色 · 目に優しい' },
      sage: { name: '青磁', description: '落ち着いた青緑 · 目を休める' },
      mist: { name: '霧藍', description: '冷静な霧藍 · 読書に集中' },
      midnight: { name: '夜読', description: '暗い紙面 · やわらかな文字' },
    },
  },
  zoom: {
    fitWidth: '幅に合わせる',
    fitPage: 'ページに合わせる',
    menuHeading: 'ズーム方法',
    fixedHeading: '固定倍率',
    presetAria: (percent) => `${percent}% ズーム、${percent}% に設定`,
    hint: 'Ctrl キーを押しながらマウスホイールを回すと、すばやく拡大・縮小できます。',
    buttonAria: (label, percent) => `ズーム方法、現在 ${label}、実際 ${percent}`,
    buttonTitle: (percent) => `ズーム方法 · 実際 ${percent} · Ctrl + ホイールでズーム`,
    buttonAriaIdle: 'ズーム方法',
    buttonTitleIdle: 'ズーム方法',
  },
  fullscreen: {
    enterLabel: '全画面表示 (F)',
    exitLabel: '全画面表示を終了 (Esc)',
    enterToast: '全画面表示にしました · Esc または F で終了',
    exitButton: '全画面表示を終了',
  },
  loading: {
    openingTitle: 'PDF を開いています',
    readingDetail: 'ドキュメントを読み込んでいます…',
    progressRead: (loaded, total) => `読み込み済み ${loaded} / ${total}`,
    layoutTitle: 'ページをレイアウトしています',
    layoutProgress: (done, total) => `レイアウトを解析中 · ${done} / ${total}`,
    progressAria: 'PDF の読み込み状況',
    initError: 'リーダーの初期化に失敗しました。このタブを閉じて PDF を開き直してください。',
  },
  errors: {
    invalidPdf: '有効な PDF ではないか、ファイルが破損しています。',
    missingPdf: 'PDF ファイルが見つかりません。移動または削除された可能性があります。',
    unexpectedResponse: 'PDF ファイルを読み込めませんでした。ファイルが存在し、現在のアカウントにアクセス権があるか確認してください。',
    generic: 'ドキュメントの読み込み中に問題が発生しました。ファイルが完全で他のプログラムに使用されていないことを確認し、もう一度お試しください。',
    errorTitle: 'この PDF を開けません',
    retry: '再試行',
    chooseOther: '別のファイルを選択',
    pageError: 'このページは表示できません',
    retryPage: 'このページを再読み込み',
  },
  password: {
    title: 'この PDF はパスワードで保護されています',
    body: 'ドキュメントのパスワードを入力すると、この端末で閲覧できます。パスワードは保存も送信もされません。',
    label: 'ドキュメントのパスワード',
    show: 'パスワードを表示',
    hide: 'パスワードを隠す',
    incorrect: 'パスワードが正しくありません。もう一度入力してください。',
    cancel: 'キャンセル',
    submit: 'ロックを解除して閲覧',
    hint: 'パスワードを忘れた場合、PDF を開くためのパスワードは回避できません。ドキュメントの提供者に確認してください。',
    required: 'この PDF を開くにはパスワードが必要です。',
    empty: 'ドキュメントのパスワードを入力してください。',
    unlocking: 'ロックを解除しています…',
    loadingTitle: 'ドキュメントのロックを解除しています',
    verifying: 'パスワードを確認しています…',
  },
  nav: {
    pageOnlyOne: 'このドキュメントは 1 ページだけです',
    pageRange: (total) => `1–${total} のページ番号を入力してください`,
    currentPageAria: (total) => `現在のページ、全 ${total} ページ`,
    currentPageAriaIdle: '現在のページ',
  },
  bookmarks: {
    addButton: '現在のページを保存',
    editButton: '現在のページのブックマークを編集',
    addButtonAria: '現在のページを保存',
    editButtonAria: (page) => `${page} ページのブックマークを編集`,
    addedToast: (page) => `ブックマークを追加しました · ${page} ページ`,
    renameAction: '名前を変更',
    alreadyToast: '現在のページにはすでにブックマークがあります',
    deleteToast: (page) => `ブックマークを削除しました · ${page} ページ`,
    undoAction: '元に戻す',
    cannotUndo: '元に戻せません：このページにはすでにブックマークがあります',
    emptyTitleToast: 'ブックマークの名前は空にできないため、元の名前を保持しました',
    emptyTitle: 'ブックマークはまだありません',
    emptyTextHtml:
      '右上のブックマークボタンをクリックするか、<kbd>B</kbd> を押して現在のページを保存します。<br>サイドバーで名前を変更したり、誤って削除したものを元に戻したりできます。',
    editInputAria: 'ブックマーク名',
    saveTitle: '保存 (Enter)',
    saveAria: '名前を保存',
    saveText: '保存',
    cancelTitle: 'キャンセル (Esc)',
    cancelAria: '名前の変更をキャンセル',
    cancelText: 'キャンセル',
    editHint: 'Enter で保存 · Esc でキャンセル',
    pageUnit: 'ページ',
    renameBookmarkAria: 'ブックマークの名前を変更',
    deleteBookmarkAria: 'ブックマークを削除',
    toggleAdd: 'ブックマークを追加 (B)',
    toggleRemove: '現在のページのブックマークを削除 (B)',
    date: {
      justNow: 'たった今保存',
      minutesAgo: (count) => `${count} 分前に保存`,
      today: (clock) => `今日 ${clock} に保存`,
      yesterday: (clock) => `昨日 ${clock} に保存`,
      monthDay: (month, day) => `${month}月${day}日 に保存`,
      yearMonthDay: (year, month, day) => `${year}年${month}月${day}日 に保存`,
    },
  },
  outline: {
    generate: 'ワンクリックで目次生成',
    regenerate: '目次を再生成',
    generating: '目次を生成しています…',
    generateTitle: 'ドキュメント内の見出しを自動認識し、クリックで移動できる目次を生成します',
    regenerateTitle: '見出しを再解析して生成済みの目次を更新します',
    generatingTitle: '見出しを解析しています…',
    generateAria: 'ワンクリックで目次生成',
    regenerateAria: '目次を再生成',
    clear: '目次をクリア',
    restoreBuiltin: '組み込み目次に戻す',
    clearTitle: '生成した目次をクリア',
    restoreTitle: '生成した目次をクリアして PDF の組み込み目次に戻す',
    progressInitial: '目次を生成しています…',
    progressOrganizing: '見出しの階層を整理しています…',
    progressAnalyzing: (percent) => `見出しを解析中 · ${percent}%`,
    summaryIntelligent: (count, source) => `自動生成の目次 · ${count} 項目 · ${source}`,
    summaryBuiltin: (count) => `ドキュメント目次 · ${count} 項目`,
    localOnlyTitle: '目次はこの端末で生成され、この端末にのみ保存されます',
    sourceHeadings: '見出しから認識',
    sourceBookmarks: 'ブックマークから整理',
    sourcePages: 'ページ見出しから整理',
    toastSourceHeadings: '見出しから生成',
    toastSourceBookmarks: 'ブックマークから整理',
    toastSourcePages: 'ページ見出しから整理',
    skeletonReading: 'ドキュメントの目次を読み込んでいます',
    skeletonGenerating: '目次を生成しています',
    errorTitle: '目次を読み込めませんでした',
    errorTextHtml:
      'このドキュメントの組み込み目次を一時的に読み込めません。<br>上の「ワンクリックで目次生成」をクリックするか、ブックマークを引き続き利用できます。',
    emptyTitle: '組み込み目次がありません',
    emptyTextHtml:
      '上の「ワンクリックで目次生成」をクリックすると、ドキュメント内の見出しを自動認識します。<br>先に「ブックマーク」で気になるページを保存することもできます。',
    entryTitle: (title, page) => `${title} · ${page} ページ`,
    generatedToast: (count, source) => `目次を生成しました · ${count} 項目（${source}）`,
    failedToast: '目次の生成に失敗しました。もう一度お試しください',
    noTextToast: '目次を生成できるテキストが見つかりませんでした。先にページをブックマークしてください',
    clearedBuiltinToast: '生成した目次をクリアし、組み込み目次に戻しました',
    clearedToast: '生成した目次をクリアしました',
  },
  toast: {
    dismiss: '通知を閉じる',
  },
  language: {
    followSystem: 'システム設定に従う',
    buttonAria: (name) => `表示言語を変更、現在：${name}`,
    switched: (name) => `表示言語を ${name} に切り替えました`,
  },
  fatal: {
    title: 'Honhsi PDF の起動に失敗しました',
    note: 'このタブを閉じて再試行してください。問題が続く場合は「Honhsi PDF」出力パネルを確認してください。',
  },
  host: {
    actionFailed: (action) => `Honhsi PDF：${action}に失敗しました。もう一度お試しください。`,
    saveTheme: 'ドキュメントテーマの保存',
    saveLanguage: '表示言語の保存',
    openLink: 'リンクを開く',
    handleRequest: 'リーダーのリクエスト処理',
    openLinkWarning: 'Honhsi PDF：このリンクを外部アプリで開けませんでした。',
    openDialogTitle: '閲覧する PDF を選択',
    openDialogLabel: '開いて閲覧',
    pdfFilter: 'PDF ドキュメント',
    openFileFailed: 'Honhsi PDF：選択したファイルを開けませんでした。',
  },
};

export const MESSAGES: Record<LanguageId, Messages> = {
  'zh-CN': zhCN,
  'zh-TW': zhTW,
  en,
  ko,
  ja,
};

/** Language names always shown in their own language, independent of the current UI locale. */
export const LANGUAGE_NATIVE_NAMES: Record<LanguageId, string> = {
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
  en: 'English',
  ko: '한국어',
  ja: '日本語',
};

export function getMessages(language: unknown): Messages {
  return MESSAGES[isSupportedLanguage(language) ? language : DEFAULT_LANGUAGE];
}

export function isSupportedLanguage(value: unknown): value is LanguageId {
  return typeof value === 'string' && (LANGUAGE_IDS as readonly string[]).includes(value);
}

export interface StoredLanguagePreference {
  /** `auto` follows the system language; otherwise the user pinned a locale. */
  setting: LanguageSettingId;
  /** The explicit `honhsiPdf.language` setting value we last synced with, or null. */
  configured: LanguageSettingId | null;
}

/** Defensively reads the local language preference saved alongside the document state. */
export function parseStoredLanguagePreference(raw: unknown): StoredLanguagePreference | null {
  if (isLanguageSettingId(raw)) {
    return { setting: raw, configured: null };
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const record = raw as Record<string, unknown>;
    if (isLanguageSettingId(record.setting)) {
      return {
        setting: record.setting,
        configured: isLanguageSettingId(record.configured) ? record.configured : null,
      };
    }
    // Backward compatibility with the first stored format: { language, configured }.
    if (isSupportedLanguage(record.language)) {
      return {
        setting: record.language,
        configured: isLanguageSettingId(record.configured) ? record.configured : null,
      };
    }
  }
  return null;
}

/**
 * Matches a BCP 47 locale (for example `zh_CN`, `zh-Hant-TW`, `en-US`, `ko-KR`,
 * `ja-JP`) against the five interface languages we ship.
 */
export function matchSystemLanguage(raw: unknown): LanguageId | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const tag = raw.trim().toLowerCase().replace(/_/g, '-');
  if (!tag) {
    return null;
  }
  if (tag === 'zh' || tag.startsWith('zh-')) {
    return /(?:^|-)hant(?:-|$)|^zh-(?:tw|hk|mo)(?:-|$)/.test(tag) ? 'zh-TW' : 'zh-CN';
  }
  if (/^ko(?:-|$)/.test(tag)) {
    return 'ko';
  }
  if (/^ja(?:-|$)/.test(tag)) {
    return 'ja';
  }
  if (/^en(?:-|$)/.test(tag)) {
    return 'en';
  }
  return null;
}

/** Resolves the first recognizable system locale, falling back to English. */
export function resolveSystemLanguage(
  candidates: readonly unknown[] | unknown,
  fallback: LanguageId = 'en',
): LanguageId {
  const list = Array.isArray(candidates) ? candidates : [candidates];
  for (const candidate of list) {
    const matched = matchSystemLanguage(candidate);
    if (matched) {
      return matched;
    }
  }
  return fallback;
}

/**
 * Decides the effective interface language from:
 * - `explicit`: the value explicitly stored in `honhsiPdf.language`, if any;
 * - `stored`: the choice remembered locally by the reader (survives a stale settings schema);
 * - `systemLanguage`: the supported language matching the current system/VS Code UI.
 * With no stored or explicit choice the reader follows the system language. A changed
 * explicit setting always wins; otherwise the locally remembered choice does.
 */
export function resolveLanguagePreference(input: {
  explicit: LanguageSettingId | null;
  stored: StoredLanguagePreference | null;
  systemLanguage: LanguageId;
}): {
  setting: LanguageSettingId;
  language: LanguageId;
  remembered: StoredLanguagePreference | null;
} {
  const { explicit, stored, systemLanguage } = input;
  const resolve = (setting: LanguageSettingId): LanguageId =>
    setting === 'auto' ? systemLanguage : setting;
  if (stored) {
    if (explicit !== null && explicit !== stored.configured) {
      // settings.json was edited outside the reader since our last sync.
      return {
        setting: explicit,
        language: resolve(explicit),
        remembered: { setting: explicit, configured: explicit },
      };
    }
    return { setting: stored.setting, language: resolve(stored.setting), remembered: null };
  }
  if (explicit !== null) {
    return {
      setting: explicit,
      language: resolve(explicit),
      remembered: { setting: explicit, configured: explicit },
    };
  }
  return { setting: 'auto', language: systemLanguage, remembered: null };
}

/** Localizes the relative bookmark timestamp shown under each bookmark title. */
export function formatLocalizedBookmarkDate(
  timestamp: number,
  date: BookmarkDateMessages,
  now = Date.now(),
): string {
  const diff = Math.max(0, now - timestamp);
  const minute = 60_000;
  const hour = 60 * minute;
  if (diff < minute) {
    return date.justNow;
  }
  if (diff < hour) {
    return date.minutesAgo(Math.floor(diff / minute));
  }
  const value = new Date(timestamp);
  const current = new Date(now);
  const pad = (part: number): string => String(part).padStart(2, '0');
  const clock = `${pad(value.getHours())}:${pad(value.getMinutes())}`;
  const sameDay =
    value.getFullYear() === current.getFullYear() &&
    value.getMonth() === current.getMonth() &&
    value.getDate() === current.getDate();
  if (sameDay) {
    return date.today(clock);
  }
  const yesterday = new Date(current.getFullYear(), current.getMonth(), current.getDate() - 1);
  if (
    value.getFullYear() === yesterday.getFullYear() &&
    value.getMonth() === yesterday.getMonth() &&
    value.getDate() === yesterday.getDate()
  ) {
    return date.yesterday(clock);
  }
  if (value.getFullYear() === current.getFullYear()) {
    return date.monthDay(value.getMonth() + 1, value.getDate());
  }
  return date.yearMonthDay(value.getFullYear(), value.getMonth() + 1, value.getDate());
}

/** Returns the localized zoom label ("Fit width", "Fit page" or a raw percentage). */
export function localizedZoomLabel(
  messages: Messages,
  mode: 'fit-width' | 'fit-page' | 'custom',
  percent: number,
): string {
  if (mode === 'fit-width') {
    return messages.zoom.fitWidth;
  }
  if (mode === 'fit-page') {
    return messages.zoom.fitPage;
  }
  return `${Math.round(percent)}%`;
}
