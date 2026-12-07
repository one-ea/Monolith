/* 测试共享工具：临时目录清理的 Windows 容错包装 */
import { rm } from "node:fs/promises";

/**
 * 句柄释放失败后登记待清扫的目录。
 * libsql 本地文件句柄在 close() 后约 30s（内部 keepalive 周期）才真正
 * 释放，逐个等待不现实；后续测试调用本工具时顺带重试早期路径，
 * 大部分残留会在同一轮测试跑完前被清掉，剩余交给系统临时目录生命周期。
 */
const pendingSweeps: string[] = [];

async function sweepPending(): Promise<void> {
  for (const path of [...pendingSweeps]) {
    try {
      await rm(path, { recursive: true, force: true });
      pendingSweeps.splice(pendingSweeps.indexOf(path), 1);
    } catch {
      /* 仍在句柄保持中，留待下一轮 */
    }
  }
}

/**
 * 删除临时目录。Windows 上文件句柄释放有延迟（杀毒软件、索引器、
 * libsql 关闭竞态都可能短暂持有），EBUSY/EPERM 快速重试两次；
 * 仍失败则登记延迟清扫，不把环境句柄滞留计成测试失败。
 */
export async function removeTempDir(path: string): Promise<void> {
  for (const delay of [0, 150, 300]) {
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay));
    try {
      await rm(path, { recursive: true, force: true });
      await sweepPending();
      return;
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code;
      if (code !== "EBUSY" && code !== "EPERM" && code !== "ENOTEMPTY") throw err;
    }
  }
  pendingSweeps.push(path);
}

/**
 * 测试文件级收尾：最后清扫一次仍滞留的临时目录，并对无法删除的
 * 路径显式告警——残留不再是静默行为。配合 afterAll 使用。
 */
export async function flushPendingTempDirs(): Promise<void> {
  await sweepPending();
  if (pendingSweeps.length > 0) {
    console.warn(
      `[test-cleanup] ${pendingSweeps.length} 个临时目录仍被句柄持有，留给系统临时目录生命周期处理：\n  ${pendingSweeps.join("\n  ")}`,
    );
    pendingSweeps.length = 0;
  }
}
