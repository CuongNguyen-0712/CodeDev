import { cn } from "@/lib/utils"
import { LuLoaderCircle } from "react-icons/lu"
import { useTranslations } from "next-intl"

function Spinner({
  className,
  ...props
}) {
  const t = useTranslations("shell.a11y")
  return (
    <LuLoaderCircle
      role="status"
      aria-label={t("loading")}
      className={cn("size-4 animate-spin", className)}
      {...props}
    />
  )
}

export { Spinner }
