import { describe, it, expect, vi, beforeEach } from "vitest";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const mockNotificationsState = {
  notifications: [],
  unreadCount: 0,
  error: null,
  markingAll: false,
  reload: vi.fn(async () => {}),
  markRead: vi.fn(async () => {}),
  markUnread: vi.fn(async () => {}),
  markConversationRead: vi.fn(async () => {}),
  markAllRead: vi.fn(async () => {}),
};

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
  useRouter: () => ({ push: vi.fn() }),
}));

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
  }) => React.createElement("a", { href, ...props }, children),
}));

vi.mock("next-intl", () => ({
  useTranslations: (ns: string) => {
    const dict: Record<string, string> = {
      "Header.dashboard": "Dashboard",
      "Header.openMenu": "Open menu",
      "Header.openAccountMenu": "Open account menu",
      "Header.defaultUser": "User",
      "Header.defaultAvatar": "Avatar",
      "Header.menuProfile": "Profile",
      "Header.menuSettings": "Settings",
      "Header.menuSignOut": "Sign out",
      "ModeToggle.switchMode": "Switch to light mode",
      "Notifications.title": "Notifications",
      "Notifications.bellLabel": "Notifications",
      "Notifications.bellLabelUnread": "3 unread notifications",
      "Notifications.markAllRead": "Mark all as read",
      "Notifications.viewAll": "View all notifications",
      "Sidebar.title": "WhatsApp CRM",
      "Sidebar.primaryNav": "Primary navigation",
      "Sidebar.closeMenu": "Close menu",
      "Sidebar.dashboard": "Dashboard",
      "Sidebar.inbox": "Inbox",
      "Sidebar.contacts": "Contacts",
      "Sidebar.pipelines": "Pipelines",
      "Sidebar.broadcasts": "Broadcasts",
      "Sidebar.automations": "Automations",
      "Sidebar.flows": "Flows",
      "Sidebar.n8nWorkspace": "n8n Workspace",
      "Sidebar.aiAgents": "AI Agents",
      "Sidebar.settings": "Settings",
      "Sidebar.beta": "Beta",
      "Sidebar.defaultUser": "User",
      "Sidebar.defaultAvatar": "Avatar",
      "Sidebar.menuProfile": "Profile",
      "Sidebar.menuSettings": "Settings",
      "Sidebar.menuSignOut": "Sign out",
    };
    return (key: string) => dict[`${ns}.${key}`] ?? key;
  },
}));

vi.mock("@/hooks/use-auth", () => ({
  useAuth: () => ({
    profile: { full_name: "Suman", email: "suman@example.com", avatar_url: null },
    profileLoading: false,
    account: null,
    accountRole: "owner",
    signOut: vi.fn(async () => {}),
  }),
}));

vi.mock("@/hooks/use-theme", () => ({
  useTheme: () => ({
    mode: "dark",
    toggleMode: vi.fn(),
  }),
}));

vi.mock("@/hooks/use-total-unread", () => ({
  useTotalUnread: () => 0,
}));

vi.mock("@/hooks/use-notifications", () => ({
  useNotifications: () => mockNotificationsState,
}));

import { Header } from "./header";
import { Sidebar } from "./sidebar";

describe("Header notification placement and Sidebar cleanup", () => {
  beforeEach(() => {
    mockNotificationsState.unreadCount = 0;
  });

  it("renders NotificationBell, ModeToggle, and User Profile in order in the header", () => {
    mockNotificationsState.unreadCount = 3;
    const html = renderToStaticMarkup(React.createElement(Header));

    const bellIdx = html.indexOf('aria-label="3 unread notifications"');
    const modeIdx = html.indexOf('aria-label="Switch to light mode"');
    const profileIdx = html.indexOf('aria-label="Open account menu"');

    expect(bellIdx).toBeGreaterThan(-1);
    expect(modeIdx).toBeGreaterThan(bellIdx);
    expect(profileIdx).toBeGreaterThan(modeIdx);
    expect(html).toContain(">3<");
  });

  it("caps the unread badge at 99+ and hides it when unreadCount is 0", () => {
    mockNotificationsState.unreadCount = 120;
    const htmlWithMany = renderToStaticMarkup(React.createElement(Header));
    expect(htmlWithMany).toContain(">99+<");

    mockNotificationsState.unreadCount = 0;
    const htmlEmpty = renderToStaticMarkup(React.createElement(Header));
    expect(htmlEmpty).toContain('aria-label="Notifications"');
    expect(htmlEmpty).not.toContain("bg-destructive");
  });

  it("removes the Notifications nav item from Sidebar while keeping other links", () => {
    const html = renderToStaticMarkup(React.createElement(Sidebar));

    expect(html).not.toContain('href="/notifications"');
    expect(html).toContain('href="/dashboard"');
    expect(html).toContain('href="/inbox"');
    expect(html).toContain('href="/contacts"');
    expect(html).toContain('href="/pipelines"');
    expect(html).toContain('href="/broadcasts"');
    expect(html).toContain('href="/automations"');
    expect(html).toContain('href="/flows"');
    expect(html).toContain('href="/n8n"');
    expect(html).toContain('href="/agents"');
    expect(html).toContain('href="/settings"');
  });
});
