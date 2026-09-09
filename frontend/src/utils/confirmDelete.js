import { Modal } from "antd";

/**
 * Single destructive confirmation — use for all deletes.
 * Returns a Promise that resolves when confirmed / rejects when cancelled.
 */
export function confirmDelete({
  title = "Delete?",
  content = "This cannot be undone.",
  okText = "Delete",
  cancelText = "Cancel",
} = {}) {
  return new Promise((resolve, reject) => {
    Modal.confirm({
      title,
      content,
      okText,
      okType: "danger",
      cancelText,
      centered: true,
      onOk: () => resolve(true),
      onCancel: () => reject(new Error("cancelled")),
    });
  });
}

/** Same as confirmDelete but returns false instead of rejecting on cancel. */
export async function confirmDeleteSoft(options) {
  try {
    await confirmDelete(options);
    return true;
  } catch {
    return false;
  }
}

/**
 * Non-destructive confirmation (publish, open bidding, etc.).
 * Always resolves boolean — never rejects on cancel.
 */
export function confirmAction({
  title = "Continue?",
  content,
  okText = "Continue",
  cancelText = "Cancel",
  okType = "primary",
} = {}) {
  return new Promise((resolve) => {
    Modal.confirm({
      title,
      content,
      okText,
      okType,
      cancelText,
      centered: true,
      onOk: () => resolve(true),
      onCancel: () => resolve(false),
    });
  });
}
