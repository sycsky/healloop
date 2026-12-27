import { createHashHistory, createRootRoute, createRoute, createRouter, Link, redirect, stripSearchParams } from '@tanstack/react-router'
import { AppShell } from '@/components/layout/AppShell'
import { Button } from '@/components/ui/button'
import { t } from '@/i18n'
import { AboutPage } from '@/features/about/AboutPage'
import { DETAIL_DEFAULTS, DetailPage, validateDetailSearch } from '@/features/incidents/DetailPage'
import { INBOX_DEFAULTS, InboxPage, validateInboxSearch } from '@/features/incidents/InboxPage'
import { OVERVIEW_DEFAULTS, OverviewPage, validateOverviewSearch } from '@/features/overview/OverviewPage'
import { RepoDetailPage, REPO_DEFAULTS, validateRepoSearch } from '@/features/repos/RepoDetailPage'
import { SettingsPage, validateSettingsSearch } from '@/features/settings/SettingsPage'
import { ReposPage } from '@/features/repos/ReposPage'
import { SourceDetailPage, SOURCE_DEFAULTS, validateSourceSearch } from '@/features/sources/SourceDetailPage'
import { NewSourcePage, SourcesPage, validateNewSourceSearch } from '@/features/sources/SourcesPage'

// 用 hash 路由：通知卡片、飞书/钉钉消息里的链接都是 /#/incidents/<id> 这种格式，服务端也不用为前端路由做回退

function NotFound() {
  return (
    <div className="flex flex-col items-center gap-4 py-24 text-center">
      <div className="text-base font-medium">{t('没有这个页面')}</div>
      <Button asChild variant="primary"><Link to="/">{t('回到概览')}</Link></Button>
    </div>
  )
}

const rootRoute = createRootRoute({ component: AppShell, notFoundComponent: NotFound })
const indexRoute = createRoute({
  getParentRoute: () => rootRoute, path: '/', component: OverviewPage,
  validateSearch: validateOverviewSearch, search: { middlewares: [stripSearchParams(OVERVIEW_DEFAULTS)] }
})
const inboxRoute = createRoute({
  getParentRoute: () => rootRoute, path: '/incidents', component: InboxPage,
  validateSearch: validateInboxSearch, search: { middlewares: [stripSearchParams(INBOX_DEFAULTS)] }
})
const detailRoute = createRoute({
  getParentRoute: () => rootRoute, path: '/incidents/$id', component: DetailPage,
  validateSearch: validateDetailSearch, search: { middlewares: [stripSearchParams(DETAIL_DEFAULTS)] }
})
const reposRoute = createRoute({ getParentRoute: () => rootRoute, path: '/repos', component: ReposPage })
const repoRoute = createRoute({
  getParentRoute: () => rootRoute, path: '/repos/$id', component: RepoDetailPage,
  validateSearch: validateRepoSearch, search: { middlewares: [stripSearchParams(REPO_DEFAULTS)] }
})
const sourcesRoute = createRoute({ getParentRoute: () => rootRoute, path: '/sources', component: SourcesPage })
const newSourceRoute = createRoute({ getParentRoute: () => rootRoute, path: '/sources/new', component: NewSourcePage, validateSearch: validateNewSourceSearch })
const sourceRoute = createRoute({
  getParentRoute: () => rootRoute, path: '/sources/$id', component: SourceDetailPage,
  validateSearch: validateSourceSearch, search: { middlewares: [stripSearchParams(SOURCE_DEFAULTS)] }
})
const settingsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/settings', component: SettingsPage, validateSearch: validateSettingsSearch })
const aboutRoute = createRoute({ getParentRoute: () => rootRoute, path: '/about', component: AboutPage })

// 设置密码的链接（见 Login.tsx）。登录后还停在这个地址时回到概览
const setupRoute = createRoute({ getParentRoute: () => rootRoute, path: '/setup', beforeLoad: () => { throw redirect({ to: '/', replace: true }) } })

const routeTree = rootRoute.addChildren([
  indexRoute, inboxRoute, detailRoute, reposRoute, repoRoute, sourcesRoute, newSourceRoute, sourceRoute, settingsRoute, aboutRoute, setupRoute
])

export const router = createRouter({
  routeTree,
  history: createHashHistory(),
  defaultPreload: 'intent',
  scrollRestoration: true
})

declare module '@tanstack/react-router' {
  interface Register { router: typeof router }
}
