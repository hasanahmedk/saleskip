"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { cn } from "@/lib/utils";
import { useAuth } from "@/hooks/use-auth";
import { useTotalUnread } from "@/hooks/use-total-unread";
import { useUnreadNotifications } from "@/hooks/use-unread-notifications";
import {
  Bell,
  Sparkles,
  Contact,
  Inbox,
  Kanban,
  Megaphone,
  Crown,
  LayoutDashboard,
  LogOut,
  MessageSquare,
  Users,
  Radio,
  Settings,
  Shield,
  User,
  UserCog,
  UsersRound,
  Workflow,
  X,
  Zap,
} from "lucide-react";
import type { AccountRole } from "@/lib/auth/roles";

// Per-role chip metadata used in the sidebar's account strip + the
// Members tab roster. Keeping this near both consumers in a single
// place avoids drift between the two surfaces — when a designer
// wants to recolour "agent" rows, this is the one diff.
const ROLE_CHIP: Record<
  AccountRole,
  { icon: typeof Crown; labelKey: string; className: string }
> = {
  owner: {
    icon: Crown,
    labelKey: "roleOwner",
    // Brand blue: scarce, immutable, "the boss" — gets visual emphasis.
    className:
      "border-transparent bg-badge-new-background text-badge-new-text",
  },
  admin: {
    icon: Shield,
    labelKey: "roleAdmin",
    // Primary-tinted: significant but not as scarce as owner.
    className:
      "border-transparent bg-primary-soft text-link",
  },
  agent: {
    icon: UserCog,
    labelKey: "roleAgent",
    // Neutral slate: the operational default.
    className:
      "border-transparent bg-background-tertiary-default text-text-primary",
  },
  viewer: {
    icon: User,
    labelKey: "roleViewer",
    // Muted slate: read-only role; visually quieter than agent.
    className:
      "border-border-button-default bg-background-primary-default text-text-secondary",
  },
};
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type Icon = typeof LayoutDashboard;

interface NavLeaf {
  href: string;
  labelKey: string;
  icon: Icon;
  /** Small "Beta" chip after the label. Informational only. */
  beta?: boolean;
}

/** A rail entry. With `items` it opens a second-tier panel of its pages. */
interface NavGroup {
  key: string;
  labelKey: string;
  icon: Icon;
  href: string;
  items?: NavLeaf[];
}

const primaryNav: NavGroup[] = [
  { key: "dashboard", labelKey: "dashboard", icon: LayoutDashboard, href: "/dashboard" },
  { key: "inbox", labelKey: "inbox", icon: Inbox, href: "/inbox" },
  {
    key: "customers",
    labelKey: "groupCustomers",
    icon: Users,
    href: "/contacts",
    items: [
      { href: "/contacts", labelKey: "contacts", icon: Contact },
      { href: "/pipelines", labelKey: "pipelines", icon: Kanban },
    ],
  },
  {
    key: "outreach",
    labelKey: "groupAutomation",
    icon: Radio,
    href: "/broadcasts",
    items: [
      { href: "/broadcasts", labelKey: "broadcasts", icon: Megaphone },
      { href: "/automations", labelKey: "automations", icon: Zap },
      { href: "/flows", labelKey: "flows", icon: Workflow, beta: true },
    ],
  },
  { key: "agents", labelKey: "aiAgents", icon: Sparkles, href: "/agents" },
];

const footerNav: NavGroup[] = [
  { key: "notifications", labelKey: "notifications", icon: Bell, href: "/notifications" },
  { key: "settings", labelKey: "settings", icon: Settings, href: "/settings" },
];

const isOn = (pathname: string, href: string) =>
  pathname === href || (href !== "/dashboard" && pathname.startsWith(href));

const groupOn = (pathname: string, g: NavGroup) =>
  g.items ? g.items.some((i) => isOn(pathname, i.href)) : isOn(pathname, g.href);

interface SidebarProps {
  /** Controlled on mobile by the Header's hamburger button. Ignored on lg+. */
  open?: boolean;
  onClose?: () => void;
}

import { useTranslations } from "next-intl";

export function Sidebar({ open = false, onClose }: SidebarProps) {
  const t = useTranslations("Sidebar");
  const pathname = usePathname();
  const { profile, account, accountRole, signOut } = useAuth();
  const totalUnread = useTotalUnread();
  const unreadNotifications = useUnreadNotifications();

  // The second tier follows the page you are on.
  const activeGroup = [...primaryNav, ...footerNav].find(
    (g) => g.items && groupOn(pathname, g),
  );

  // Close the drawer when route changes.
  useEffect(() => {
    onClose?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);

  // Lock body scroll and allow Escape to close while the drawer is open.
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const railButton = (g: NavGroup) => {
    const active = groupOn(pathname, g);
    const label = t(g.labelKey as string);
    const dot = g.key === "inbox" && totalUnread > 0 && !active;
    const count = g.key === "notifications" ? unreadNotifications : 0;
    return (
      <li key={g.key}>
        <Link
          href={g.href}
          aria-current={active ? "page" : undefined}
          aria-label={label}
          title={label}
          className={cn(
            // Gradient fills can't transition, so the selected fill lives on
            // a pseudo-element that fades in.
            "relative isolate flex size-11 items-center justify-center rounded-2lg transition-[background-color,box-shadow] duration-150 ease-(--ease-ui)",
            "before:absolute before:inset-0 before:-z-10 before:rounded-2lg before:bg-accent-600 before:opacity-0 before:transition-opacity before:duration-150 before:ease-(--ease-ui) before:content-['']",
            active
              ? "shadow-nav-selected before:opacity-100"
              : "hover:bg-background-secondary-hover",
          )}
        >
          <g.icon
            className={cn(
              "size-5 transition-colors duration-150",
              active ? "text-white" : "text-foreground-icon-secondary",
            )}
          />
          {dot && (
            <span
              aria-label={t("unreadConversations", { count: totalUnread })}
              className="absolute end-2 top-2 size-2 rounded-full bg-accent-500 ring-2 ring-background-secondary-default"
            />
          )}
          {count > 0 && (
            <span
              aria-label={t("unreadNotifications", { count })}
              className="absolute -end-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-accent-600 px-1 text-[10px] font-semibold text-white"
            >
              {count > 9 ? "9+" : count}
            </span>
          )}
        </Link>
      </li>
    );
  };

  return (
    <>
      {/* Backdrop - mobile only, only while the drawer is open. */}
      <button
        type="button"
        aria-label={t("closeMenu")}
        onClick={onClose}
        className={cn(
          "fixed inset-0 z-30 bg-black/40 transition-opacity duration-200 ease-(--ease-ui) lg:hidden",
          open
            ? "pointer-events-auto opacity-100"
            : "pointer-events-none opacity-0",
        )}
      />

      <div
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex h-full p-3 pl-[max(0.75rem,env(safe-area-inset-left))] pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))]",
          "transition-transform duration-250 ease-(--ease-drawer) will-change-transform",
          open ? "translate-x-0" : "-translate-x-[110%]",
          "lg:static lg:z-0 lg:translate-x-0 lg:p-0 lg:transition-none",
        )}
      >
        {/* Tier one: a slim icon rail. */}
        <aside
          className="workspace-rail flex h-full w-[68px] shrink-0 flex-col items-center justify-between overflow-hidden rounded-3xl border border-border-button-white bg-background-secondary-default py-3 shadow-sidebar"
          aria-label={t("primaryNav")}
        >
          <div className="flex min-h-0 flex-1 flex-col items-center gap-4">
            <Link
              href="/dashboard"
              aria-label={t("title")}
              title={t("title")}
              className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-600 text-white"
            >
              <MessageSquare className="size-4" />
            </Link>
            <button
              type="button"
              onClick={onClose}
              aria-label={t("closeMenu")}
              className="flex size-9 cursor-pointer items-center justify-center rounded-2lg text-foreground-icon-secondary hover:bg-background-secondary-hover lg:hidden"
            >
              <X className="size-5" />
            </button>
            <nav className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:none]">
              <ul className="flex flex-col items-center gap-1">
                {primaryNav.map(railButton)}
              </ul>
            </nav>
          </div>

          <div className="flex shrink-0 flex-col items-center gap-3 pt-3">
            <ul className="flex flex-col items-center gap-1">
              {footerNav.map(railButton)}
            </ul>
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label={profile?.full_name ?? t("defaultUser")}
                className="cursor-pointer rounded-full transition-opacity hover:opacity-80 focus:outline-none focus-visible:ring-2 focus-visible:ring-accent-500 data-popup-open:opacity-80"
              >
                <Avatar className="size-9">
                  {profile?.avatar_url ? (
                    <AvatarImage
                      src={profile.avatar_url}
                      alt={profile.full_name ?? t("defaultAvatar")}
                    />
                  ) : null}
                  <AvatarFallback className="bg-primary-soft text-body-medium text-primary">
                    {profile?.full_name?.charAt(0)?.toUpperCase() ??
                      profile?.email?.charAt(0)?.toUpperCase() ??
                      "U"}
                  </AvatarFallback>
                </Avatar>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                side="right"
                sideOffset={10}
                className="min-w-56"
              >
                <div className="px-2 py-1.5">
                  <p className="truncate text-body-medium text-text-primary">
                    {profile?.full_name ?? t("defaultUser")}
                  </p>
                  <p className="truncate text-caption-1-regular text-text-secondary">
                    {profile?.email ?? ""}
                  </p>
                  {account?.name && account.name !== profile?.full_name ? (
                    <p className="mt-1 flex items-center gap-1.5 text-caption-1-semibold text-text-secondary">
                      <UsersRound className="size-3.5 shrink-0" />
                      <span className="truncate">{account.name}</span>
                      {accountRole ? (
                        <span
                          className={`ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-caption-2-semibold ${ROLE_CHIP[accountRole].className}`}
                        >
                          {t(ROLE_CHIP[accountRole].labelKey as string)}
                        </span>
                      ) : null}
                    </p>
                  ) : null}
                </div>
                <DropdownMenuSeparator className="bg-border" />
                <DropdownMenuItem
                  render={
                    <Link
                      href="/settings?tab=profile"
                      onClick={onClose}
                      className="text-popover-foreground"
                    />
                  }
                >
                  <User className="size-4" />
                  {t("menuProfile")}
                </DropdownMenuItem>
                <DropdownMenuItem
                  render={
                    <Link
                      href="/settings?tab=whatsapp"
                      onClick={onClose}
                      className="text-popover-foreground"
                    />
                  }
                >
                  <Settings className="size-4" />
                  {t("menuSettings")}
                </DropdownMenuItem>
                <DropdownMenuSeparator className="bg-border" />
                <DropdownMenuItem onClick={signOut}>
                  <LogOut className="size-4" />
                  {t("menuSignOut")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </aside>

        {/* Tier two: the pages of the current section. Opens and closes by
            width so the content beside it slides rather than jumps. */}
        <div
          className={cn(
            "h-full shrink-0 overflow-hidden transition-[width,margin] duration-200 ease-(--ease-ui) motion-reduce:transition-none",
            activeGroup ? "ms-3 w-[216px]" : "ms-0 w-0",
          )}
          aria-hidden={!activeGroup}
        >
          <nav
            aria-label={activeGroup ? t(activeGroup.labelKey as string) : undefined}
            className="flex h-full w-[216px] flex-col gap-2 rounded-3xl border border-border-button-white bg-background-secondary-default p-3 shadow-sidebar"
          >
            {activeGroup && (
              <>
                <p className="px-2 pt-1 text-headline-semibold text-text-primary">
                  {t(activeGroup.labelKey as string)}
                </p>
                <ul className="flex flex-col gap-1">
                  {activeGroup.items!.map((item) => {
                    const active = isOn(pathname, item.href);
                    return (
                      <li key={item.href}>
                        <Link
                          href={item.href}
                          aria-current={active ? "page" : undefined}
                          className={cn(
                            "flex min-h-10 items-center gap-2 rounded-2lg px-2 transition-colors duration-150",
                            active
                              ? "bg-background-tertiary-default text-text-primary"
                              : "text-text-secondary hover:bg-background-secondary-hover",
                          )}
                        >
                          <item.icon
                            className={cn(
                              "size-5 shrink-0",
                              active
                                ? "text-accent-600"
                                : "text-foreground-icon-secondary",
                            )}
                          />
                          <span className="flex-1 truncate text-body-medium">
                            {t(item.labelKey as string)}
                          </span>
                          {item.beta && (
                            <span className="rounded-full bg-background-tertiary-default px-1.5 py-0.5 text-caption-2-semibold text-text-secondary">
                              {t("beta")}
                            </span>
                          )}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </nav>
        </div>
      </div>
    </>
  );
}
