import { NotificacoesClient } from "@/components/NotificacoesClient";
import { requireUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import type { NotificationItem } from "@/types";

const PAGE_SIZE = 25;

const NOTIFICATION_SELECT = {
  id: true,
  userId: true,
  type: true,
  title: true,
  body: true,
  link: true,
  read: true,
  emailSent: true,
  proposedProblemId: true,
  createdAt: true,
} as const;

export default async function NotificacoesPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  const [resolvedParams, currentUser] = await Promise.all([
    searchParams,
    requireUser(),
  ]);

  const parsedPage = Number.parseInt(resolvedParams.page ?? "1", 10);
  const requestedPage =
    Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : 1;

  const [initialRaw, totalCount, unreadCount] = await Promise.all([
    prisma.notification.findMany({
      where: { userId: currentUser.id },
      orderBy: { createdAt: "desc" },
      select: NOTIFICATION_SELECT,
      take: PAGE_SIZE,
      skip: (requestedPage - 1) * PAGE_SIZE,
    }),
    prisma.notification.count({
      where: { userId: currentUser.id },
    }),
    prisma.notification.count({
      where: { userId: currentUser.id, read: false },
    }),
  ]);

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const currentPage = Math.min(requestedPage, totalPages);

  const notificationsRaw =
    requestedPage > totalPages && totalCount > 0
      ? await prisma.notification.findMany({
          where: { userId: currentUser.id },
          orderBy: { createdAt: "desc" },
          select: NOTIFICATION_SELECT,
          take: PAGE_SIZE,
          skip: (currentPage - 1) * PAGE_SIZE,
        })
      : initialRaw;

  const notifications: NotificationItem[] = notificationsRaw.map((n) => ({
    id: n.id,
    userId: n.userId,
    type: n.type,
    title: n.title,
    body: n.body,
    link: n.link,
    read: n.read,
    emailSent: n.emailSent,
    proposedProblemId: n.proposedProblemId,
    createdAt: n.createdAt.toISOString(),
  }));

  return (
    <NotificacoesClient
      notifications={notifications}
      totalCount={totalCount}
      unreadCount={unreadCount}
      currentPage={currentPage}
      pageSize={PAGE_SIZE}
    />
  );
}
