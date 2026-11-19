import { getTranslations } from "next-intl/server";
import { localeAlternates } from "@/lib/localization/alternates";
import { HydrationBoundary, QueryClient, dehydrate } from "@tanstack/react-query";

import RoadmapPage from "@/components/roadmap/roadmapPage";

import { roadmapService } from "@/services/roadmap.service";
import { roadmapQueries } from "@/queries/roadmap.query";
import PageMessages from "@/components/layouts/pageMessages";

export async function generateMetadata({ params }) {
	const { locale } = await params;
	const t = await getTranslations({ locale, namespace: "roadmap.meta" });

	return {
		title: `${t("title")} | CodeDev`,
		description: t("description"),
		alternates: localeAlternates("/roadmap", locale),
		// Translated in full, so /vi is indexed too (the layout marks other /vi pages noindex).
		robots: { index: true, follow: true },
	};
}

// The list is the same for everyone (cached in Redis) and is rendered into the HTML. The search and
// level filter live in the URL, so the list is rendered per request, filtered view included.
async function RoadmapList({ searchParams }) {
	await searchParams;

	const queryClient = new QueryClient();
	const roadmaps = await roadmapService.getList().catch((error) => {
		// The client fetches it again and shows Retry if that fails too.
		console.error("Failed to prefetch the roadmap list:", error);
		return null;
	});
	if (roadmaps) queryClient.setQueryData(roadmapQueries.list().queryKey, roadmaps);

	return (
		<HydrationBoundary state={dehydrate(queryClient)}>
			<RoadmapPage />
		</HydrationBoundary>
	)
}

// The list is the main content and follows the URL; as on /course, a <Suspense> around it would
// show it late, so the route renders per request.
export const instant = false;

export default function Page({ searchParams }) {
	return (
		<PageMessages namespaces={["roadmap", "onboarding"]}>
			<RoadmapList searchParams={searchParams} />
		</PageMessages>
	)
}
