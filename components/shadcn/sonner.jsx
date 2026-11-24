"use client"

import { LuCircleCheck, LuInfo, LuLoaderCircle, LuOctagonX, LuTriangleAlert } from "react-icons/lu"
import { Toaster as Sonner } from "sonner";

import { useTheme } from "@/contexts/themeContext";

import { useIsMobile } from "@/hooks/use-mobile";

// Where each zone stands (notify in components/ui/alert picks one). A phone has one stack, at the top, under the navbar.
const ZONES = {
  // Confirmations and problems of what the user just did: low centre, where their hands are.
  feedback: { position: "bottom-center", offset: { bottom: "calc(1rem + env(safe-area-inset-bottom))" } },
  // What happens to the learner (rewards, messages): under the navbar's account cluster.
  activity: { position: "top-right", offset: { top: "calc(3.75rem + env(safe-area-inset-top))", right: "calc(1rem + env(safe-area-inset-right))" } },
};
const PHONE = { position: "top-right", offset: { right: "calc(1rem + env(safe-area-inset-right))" } };

// Follows the app's own light / dark switch (stores/themeStore.js), not the OS setting.
const Toaster = ({
  closeLabel,
  zone = "feedback",
  ...props
}) => {
  const { theme } = useTheme();
  const mobile = useIsMobile();
  return (
    <Sonner
      id={zone}
      theme={theme === "dark" ? "dark" : "light"}
      className={`app-toaster app-toaster-${zone}`}
      {...(mobile ? PHONE : ZONES[zone])}
      gap={8}
      toastOptions={{ closeButtonAriaLabel: closeLabel }}
      icons={{
        success: <LuCircleCheck className="size-4 text-success" />,
        info: <LuInfo className="size-4 text-info" />,
        warning: <LuTriangleAlert className="size-4 text-warning" />,
        error: <LuOctagonX className="size-4 text-destructive" />,
        loading: <LuLoaderCircle className="size-4 animate-spin" />,
      }}
      style={
        {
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
