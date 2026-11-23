import DefaultLayout from "@/components/layouts/defaultLayout";
import PageMessages from "@/components/layouts/pageMessages";

// A full-screen writing page: no app header or sidebar, like the learning workspace.
export default function Layout({ children }) {
    return (
        <PageMessages namespaces={["blog"]}>
            <DefaultLayout privatePage enter={false}>{children}</DefaultLayout>
        </PageMessages>
    );
}
