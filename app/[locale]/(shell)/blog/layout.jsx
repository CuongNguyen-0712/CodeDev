import PageMessages from "@/components/layouts/pageMessages";

export default function Layout({ children }) {
    return <PageMessages namespaces={["blog"]}>{children}</PageMessages>;
}
