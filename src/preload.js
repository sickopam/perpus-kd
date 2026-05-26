const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('api', {
  books: {
    all:    ()      => ipcRenderer.invoke('books:all'),
    search: (q)     => ipcRenderer.invoke('books:search', q),
    byNo:   (no)    => ipcRenderer.invoke('books:byNo', no),
    stats:  ()      => ipcRenderer.invoke('books:stats'),
    image:  (nama)  => ipcRenderer.invoke('books:image', nama),
  },
  loans: {
    create:       (data)   => ipcRenderer.invoke('loans:create', data),
    return:       (id)     => ipcRenderer.invoke('loans:return', id),
    active:       ()       => ipcRenderer.invoke('loans:active'),
    history:      ()       => ipcRenderer.invoke('loans:history'),
    clearHistory: ()       => ipcRenderer.invoke('loans:clearHistory'),
  },
  activity: {
    get:   () => ipcRenderer.invoke('activity:get'),
    clear: () => ipcRenderer.invoke('activity:clear'),
  },
});