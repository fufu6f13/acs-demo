import i18n from "i18next";
import { initReactI18next } from "react-i18next";

import zhCN from "./locales/zh-CN.json";
import zhTW from "./locales/zh-TW.json";
// import en from "./locales/en.json";
// import ja from "./locales/ja.json";
// import ko from "./locales/ko.json";

// 多国语系资源
const resources = {
  "zh-CN": { translation: zhCN },
  "zh-TW": { translation: zhTW },
  // en: { translation: en },
  // ja: { translation: ja },
  // ko: { translation: ko },
};

// 根据已注册的语言资源生成语言选择列表
export const languages = Object.entries(resources).map(([code, resource]) => ({
  code,
  label: resource.translation.language,
}));

// 默认语言
const defaultLanguage = "zh-CN";

// 保存语言的 localStorage Key
const storageKey = "acs-language";

// 初始化多国语系
void i18n.use(initReactI18next).init({
  resources,

  // 优先使用上一次选择的语言
  lng: localStorage.getItem(storageKey) || defaultLanguage,

  // 缺少翻译时使用默认语言
  fallbackLng: defaultLanguage,

  // 限制支持的语言范围
  supportedLngs: Object.keys(resources),

  interpolation: {
    escapeValue: false,
  },
});

// 语言切换后保存语言设置
i18n.on("languageChanged", (language) => {
  localStorage.setItem(storageKey, language);
  document.documentElement.lang = language;
});

// 设置当前 HTML 文档语言
document.documentElement.lang = i18n.resolvedLanguage || defaultLanguage;

export default i18n;
