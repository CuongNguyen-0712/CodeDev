import PageMessages from "@/components/layouts/pageMessages";

export default function Layout({ children }) {
    return <PageMessages namespaces={["profile", "learning", "ranking"]}>{children}</PageMessages>;
}
