// Relais TCP LOCAL qui retarde chaque morceau échangé entre Next et la base Supabase locale, pour que les appels se
// chevauchent comme face à la base en ligne (allers-retours de plusieurs dizaines de millisecondes). Sans lui, la base
// locale répond si vite que les appels simultanés ne se chevauchent presque pas.

import net from 'node:net'

/** Relaie 127.0.0.1:listenPort vers 127.0.0.1:targetPort, chaque morceau retardé de delayMs (dans l'ordre) */
export function startLatencyProxy({ listenPort, targetPort, delayMs }) {
  const sockets = new Set()
  const relay = (from, to) => {
    let queue = Promise.resolve()
    from.on('data', (chunk) => {
      from.pause()
      queue = queue
        .then(() => new Promise((resolve) => setTimeout(resolve, delayMs)))
        .then(() => {
          if (!to.destroyed) to.write(chunk)
          from.resume()
        })
    })
    from.on('end', () => queue.then(() => to.end()))
    from.on('error', () => to.destroy())
  }
  const server = net.createServer((client) => {
    const upstream = net.connect(targetPort, '127.0.0.1')
    for (const socket of [client, upstream]) {
      sockets.add(socket)
      socket.on('close', () => sockets.delete(socket))
    }
    relay(client, upstream)
    relay(upstream, client)
  })
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(listenPort, '127.0.0.1', () =>
      resolve({
        close() {
          for (const socket of sockets) socket.destroy()
          server.close()
        },
      })
    )
  })
}
