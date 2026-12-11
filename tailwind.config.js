/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],

  theme: {
    extend: {
      colors: {
        // 基础背景
        app: "var(--color-app)",
        surface: "var(--color-surface)",
        muted: "var(--color-muted)",

        // 文字颜色
        primary: "var(--color-primary)",
        secondary: "var(--color-secondary)",

        // 边框颜色
        border: "var(--color-border)",
        "sidebar-border": "var(--color-sidebar-border)",

        // 主题颜色
        accent: "var(--color-accent)",
        "on-accent": "var(--color-on-accent)",

        // 品牌颜色
        brand: "var(--color-brand)",
        "on-brand": "var(--color-on-brand)",

        // 状态颜色
        danger: "var(--color-danger)",
        warning: "var(--color-warning)",
        success: "var(--color-success)",

        // 功能颜色
        overlay: "var(--color-overlay)",
        "qr-background": "var(--color-qr-background)",
        "theme-icon": "var(--color-theme-icon)",
      },

      backgroundImage: {
        login: "var(--background-login)",
      },

      boxShadow: {
        card: "var(--shadow-card)",
      },

      fontFamily: {
        sans: [
          "Segoe UI",
          "Microsoft YaHei",
          "Microsoft JhengHei",
          "PingFang SC",
          "PingFang TC",
          "Arial",
          "sans-serif",
        ],
        mono: ["JetBrains Mono", "Consolas", "monospace"],
      },
    },
  },

  plugins: [],
};
