import { createHashHistory, createRootRoute, createRoute, createRouter, Link, stripSearchParams } from '@tanstack/react-router'
import { AppShell } from '@/components/layout/AppShell'
import { Button } from '@/components/ui/button'
import { DETAIL_DEFAULTS, DetailPage, validateDetailSearch } from '@/features/incidents/DetailPage'
import { INBOX_DEFAULTS, InboxPage, validateInboxSearch } from '@/features/incidents/InboxPage'
import { OVERVIEW_DEFAULTS, OverviewPage, validateOverviewSearch } from '@/features/overview/OverviewPage'
import { ReposPage, SettingsPage, SourcesPage } from '@/pages/legacy'

// 用 hash 路由：通知卡片、飞书/钉钉消息里的链接都是 /#/incidents/<id> 这种格式，服务端也不用为前端路由做回退

function NotFound() {
  return (
    <div className="flex flex-col items-center gap-4 py-24 text-center">
      <div className="text-base font-medium">没有这个页面</div>
      <Button asChild variant="primary"><Link to="/">回到概览</Link></Button>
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
const sourcesRoute = createRoute({ getParentRoute: () => rootRoute, path: '/sources', component: SourcesPage })
const settingsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/settings', component: SettingsPage })

const routeTree = rootRoute.addChildren([indexRoute, inboxRoute, detailRoute, reposRoute, sourcesRoute, settingsRoute])

export const router = createRouter({
  routeTree,
  history: createHashHistory(),
  defaultPreload: 'intent',
  scrollRestoration: true
})

declare module '@tanstack/react-router' {
  interface Register { router: typeof router }
}
