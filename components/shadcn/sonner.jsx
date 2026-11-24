"use client"

import { LuCircleCheck, LuInfo, LuLoaderCircle, LuOctagonX, LuTriangleAlert } from "react-icons/lu"
import { Toaster as Sonner } from "sonner";

import { useTheme } from "@/contexts/themeContext";

// Follows the app's own light / dark switch (stores/themeStore.js), not the OS setting.
const Toaster = ({
  ...props
}) => {
  const { theme } = useTheme();
  return (
    <Sonner
      theme={theme === "dark" ? "dark" : "light"}
      className="toaster group font-sans"
      icons={{
        success: <LuCircleCheck className="size-4 shrink-0 text-success" />,
        info: <LuInfo className="size-4 shrink-0 text-info" />,
        warning: <LuTriangleAlert className="size-4 shrink-0 text-warning" />,
        error: <LuOctagonX className="size-4 shrink-0 text-destructive" />,
        loading: <LuLoaderCircle className="size-4 shrink-0 animate-spin" />,
      }}
      toastOptions={{
        classNames: {
          toast:
            "group toast font-sans group-[.toaster]:bg-popover group-[.toaster]:text-popover-foreground group-[.toaster]:border-border group-[.toaster]:shadow-lg group-[.toaster]:rounded-lg",
          title: "text-[13px] font-medium leading-snug text-popover-foreground",
          description: "text-xs text-muted-foreground leading-relaxed",
          actionButton:
            "group-[.toast]:bg-primary group-[.toast]:text-primary-foreground hover:group-[.toast]:bg-primary-hover group-[.toast]:text-xs group-[.toast]:font-medium group-[.toast]:px-2.5 group-[.toast]:py-1 group-[.toast]:rounded-md group-[.toast]:transition-colors",
          cancelButton:
            "group-[.toast]:bg-muted group-[.toast]:text-muted-foreground hover:group-[.toast]:bg-muted/80 group-[.toast]:text-xs group-[.toast]:font-medium group-[.toast]:px-2.5 group-[.toast]:py-1 group-[.toast]:rounded-md group-[.toast]:transition-colors",
          closeButton:
            "group-[.toast]:bg-popover group-[.toast]:text-muted-foreground hover:group-[.toast]:text-foreground group-[.toast]:border-border group-[.toast]:hover:bg-muted group-[.toast]:transition-colors",
        },
      }}
      style={
        {
          fontFamily: "var(--font-sans)",
          "--normal-bg": "var(--popover)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border)",
          "--border-radius": "var(--radius)"
        }
      }
      {...props}
    />
  );
}

export { Toaster }
