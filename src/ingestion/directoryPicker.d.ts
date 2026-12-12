// lib.dom does not type showDirectoryPicker. It is optional because Brave and
// Firefox remove it, and `mode: 'read'` is the only mode this app may request.
interface Window {
  showDirectoryPicker?: (options: { mode: 'read' }) => Promise<FileSystemDirectoryHandle>;
}
