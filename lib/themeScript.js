// Applies the saved / system theme before the first paint (contexts/themeContext.jsx keeps it in sync afterwards).
// Rendered by components/layouts/themeScript.jsx (AppDocument and app/global-not-found.jsx).
export const THEME_SCRIPT = "try{var t=localStorage.getItem('theme');if(t==='dark'||(t!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches))document.documentElement.classList.add('dark')}catch(e){}";
