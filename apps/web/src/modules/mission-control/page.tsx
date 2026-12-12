import { headers } from "next/headers";
import { readApprovedGallery } from "@wuff/domain/modules/mission-control/blob-staging";
import { ownerGallery, approvedGallery } from "./approved-gallery";
import { reviewsEnabled, reviewDataset } from "./production-review";
import { notFound } from "next/navigation";
import { idSchema } from "@wuff/contracts";
import {
  craftsSection,
  missionSection,
  type CraftsPage,
} from "@wuff/contracts/modules/mission-control";
import { getList, getListReminders } from "@wuff/domain/modules/todo";
import { PortalPage } from "@/components/portal-page";
import { pageActor } from "@/lib/auth/server";
import { MissionControl } from "./workspace";
import { readCollectionCheckpoint } from "./collection";
import { taskCategory, type Workspace } from "./model";

export const metadata = { title: "Mission Control · Wuff Empire" };

export default async function MissionPage({
  params,
}: {
  params: Promise<{ section?: string[] }>;
}) {
  const path = (await params).section ?? [];
  const section = missionSection(path);
  if (!section) notFound();
  const craftsPage = craftsSection(path);
  return (
    <PortalPage
      destination="/mission-control"
      returnPath={
        path.length ? "/mission-control/" + path.join("/") : undefined
      }
    >
      <AuthorizedWorkspace
        section={section}
        craftsPage={craftsPage}
        batchId={path[2] === "batch" ? path[3] : undefined}
      />
    </PortalPage>
  );
}

async function AuthorizedWorkspace({
  section,
  craftsPage,
  batchId,
}: {
  section: NonNullable<ReturnType<typeof missionSection>>;
  craftsPage?: CraftsPage;
  batchId?: string;
}) {
  const actor = await pageActor();
  const listId = idSchema.safeParse(process.env.MISSION_CONTROL_LIST_ID);
  let data: Workspace = { source: "unavailable", tasks: [], reminders: null };
  if (listId.success) {
    const [list, reminders] = await Promise.allSettled([
      getList(actor, listId.data),
      getListReminders(actor, { listId: listId.data }),
    ]);
    if (list.status === "fulfilled") {
      const sections = new Map(
        list.value.sections.map(({ id, title }) => [id, title]),
      );
      data = {
        source: "live",
        verifiedAt: new Date().toISOString(),
        collection: readCollectionCheckpoint(
          process.env.MISSION_CONTROL_COLLECTION_CHECKPOINT,
        ),
        tasks: list.value.tasks.map((task) => ({
          id: task.id,
          title: task.title,
          path: task.path,
          key: task.key,
          status: task.status,
          priority: task.priority,
          completed: task.completed,
          completedAt: task.completedAt,
          dueDate: task.dueDate,
          category: taskCategory(
            sections.get(task.sectionId ?? "") ?? "",
            task.content,
          ),
          craftsLane: craftsPage
            ? craftsLane(sections.get(task.sectionId ?? ""))
            : undefined,
        })),
        reminders:
          reminders.status === "fulfilled" ? reminders.value.reminders : null,
      };
    } else {
      const status = (list.reason as { status?: number } | null)?.status;
      if (status !== 403 && status !== 404) data.source = "error";
    }
  }
  const gallery = ownerGallery(actor.id, process.env.MISSION_CONTROL_GALLERY);
  if (gallery) {
    // Never overwrite an existing list checkpoint or mix two collections.
    data.collection ??= gallery.checkpoint;
    const checkpoint = data.collection;
    if (
      (craftsPage === "collection-overview" ||
        craftsPage === "collection-artwork") &&
      checkpoint.name === gallery.checkpoint.name &&
      checkpoint.date === gallery.checkpoint.date
    ) {
      try {
        const blob = await readApprovedGallery(
          {
            storeId: process.env.MISSION_CONTROL_BLOB_STORE_ID ?? "",
            oidcToken:
              (await headers()).get("x-vercel-oidc-token") ??
              process.env.VERCEL_OIDC_TOKEN ??
              "",
          },
          gallery.digest,
        );
        const items = approvedGallery(blob, checkpoint);
        data.approvedArtwork =
          craftsPage === "collection-overview" ? items?.slice(0, 5) : items;
        if (!items)
          console.warn("Mission Control gallery failed verification.");
      } catch {
        console.warn("Mission Control gallery unavailable.");
      }
    }
  }
  if (
    reviewsEnabled() &&
    (craftsPage === "artwork-review" || craftsPage?.startsWith("review-"))
  ) {
    data.review = await reviewDataset(actor);
  }
  return (
    <MissionControl
      section={section}
      craftsPage={craftsPage}
      batchId={batchId}
      data={data}
      accountKey={actor.id}
    />
  );
}

function craftsLane(title?: string) {
  if (title?.trim().toLowerCase() === "production checklist")
    return "production";
  if (title?.trim().toLowerCase() === "marketing & launch") return "marketing";
}
