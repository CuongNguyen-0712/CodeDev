import { getMessages } from "next-intl/server";

import { pickMessages } from "@/i18n/clientMessages";
import MergeMessages from "@/components/layouts/mergeMessages";

// Ships the whole namespaces a page's client components use on top of the root document's set
// (i18n/clientMessages). Whole namespaces only: the merge is shallow, so a branch would replace one.
export default async function PageMessages({ namespaces, children }) {
    const messages = pickMessages(await getMessages(), namespaces);
    return <MergeMessages messages={messages}>{children}</MergeMessages>;
}
