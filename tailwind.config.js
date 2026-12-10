/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],

  theme: {
    extend: {
      colors: {
        app: "var(--color-app)",
        surface: "var(--color-surface)",
        muted: "var(--color-muted)",

        primary: "var(--color-primary)",
        secondary: "var(--color-secondary)",
        border: "var(--color-border)",
        // sidebar: "var(--color-sidebar)",
        "sidebar-border": "var(--color-sidebar-border)",

        accent: "var(--color-accent)",
        "on-accent": "var(--color-on-accent)",

        brand: "var(--color-brand)",
        "on-brand": "var(--color-on-brand)",

        danger: "var(--color-danger)",
        warning: "var(--color-warning)",
        success: "var(--color-success)",
        overlay: "var(--color-overlay)",
        "qr-background": "var(--color-qr-background)",
        'theme-icon': 'var(--color-theme-icon)',
      },

      backgroundImage: {
        login: "var(--background-login)",
      },

      boxShadow: {
        card: "var(--shadow-card)",
      },

      fontFamily: {
        sans: [
          "Inter",
          "Noto Sans TC",
          "PingFang SC",
          "Microsoft YaHei",
          "sans-serif",
        ],
        mono: ["JetBrains Mono", "Consolas", "monospace"],
      },
    },
  },

  plugins: [],
};
