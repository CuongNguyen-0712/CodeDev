import PageMessages from "@/components/layouts/pageMessages";
import MessagesFrame from "@/components/chat/messagesFrame";

export default function MessagesLayout({ children }) {
    return (
        <PageMessages namespaces={["chat", "contact"]}>
            <MessagesFrame>{children}</MessagesFrame>
        </PageMessages>
    );
}
