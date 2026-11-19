import PageMessages from "@/components/layouts/pageMessages";

export default function Layout({ children }) {
    return <PageMessages namespaces={["commerce"]}>{children}</PageMessages>;
}
