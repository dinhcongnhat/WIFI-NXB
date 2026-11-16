/** A missing or failed observation cannot establish an incident-free system. */
export function eventDataState(response: any): { available: boolean; label: string; degraded?: boolean } {
  const available = response?.success === true && response?.data != null;
  const degraded = available && response?.quality === "degraded";
  return {
    available,
    label: degraded
      ? "Đang dùng dữ liệu dự phòng; trạng thái Zabbix chưa đầy đủ"
      : available ? "Theo bộ lọc hiện tại" : response?.error || (response ? "Chưa có dữ liệu sự cố" : "Đang tải dữ liệu sự cố"),
    ...(degraded ? { degraded: true } : {}),
  };
}
