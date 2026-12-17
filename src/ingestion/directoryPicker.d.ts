// lib.dom does not type showDirectoryPicker. It is optional because Brave and
// Firefox remove it, and `mode: 'read'` is the only mode this app may request.
interface Window {
  showDirectoryPicker?: (options: { mode: 'read' }) => Promise<FileSystemDirectoryHandle>;
}

// Nor the permission calls that a handle kept from an earlier visit needs. Only Chromium has them.
interface FileSystemHandle {
  queryPermission?: (descriptor: { mode: 'read' }) => Promise<PermissionState>;
  requestPermission?: (descriptor: { mode: 'read' }) => Promise<PermissionState>;
}
