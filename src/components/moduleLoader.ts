// Browsers can remember a failed import for the lifetime of the document.
// Keep successful modules and share in-flight requests. After a failure each
// new attempt, including the first one next game, needs a fresh module URL.
export function moduleLoader<T>(name: 'AIModel' | 'ScoreChart', initial: () => Promise<T>) {
    let cached: Promise<T> | undefined
    let attempt = 0

    function request(): Promise<T> {
        const id = attempt++
        if (!id) return initial()
        const file = document.head.querySelector<HTMLMetaElement>(`meta[name="module-${name}"]`)?.content
        if (!file || !/^\/(static|src)\//.test(file)) return initial()
        return import(/* @vite-ignore */ `${file}?retry=${id}`)
    }

    async function load() {
        try {
            return await request()
        } catch {
            await new Promise(resolve => setTimeout(resolve, 1000))
            return request()
        }
    }

    return () => cached ??= load().catch(error => {
        cached = undefined
        throw error
    })
}
