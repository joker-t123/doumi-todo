import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PointReminderDefinition, ScheduledItem, ScheduleSeries } from "../types";
import { UnifiedItemEditor } from "./UnifiedItemEditor";

const futureDate = new Date(2099, 0, 5, 9, 0);

function makeProps() {
  return {
    open: true,
    date: futureDate,
    onClose: vi.fn(),
    onSaveItem: vi.fn().mockResolvedValue(undefined),
    onSaveSeries: vi.fn().mockResolvedValue(undefined),
    onSaveSeriesOccurrence: vi.fn().mockResolvedValue(undefined),
    onSaveReminder: vi.fn().mockResolvedValue(undefined),
    onDeleteItem: vi.fn().mockResolvedValue(undefined),
    onDeleteSeriesOccurrence: vi.fn().mockResolvedValue(undefined),
    onDeleteReminder: vi.fn().mockResolvedValue(undefined),
  };
}

function setWheelTime(label: string, hour: number, minute: number) {
  fireEvent.click(screen.getByRole("button", { name: label }));
  const hourWheel = screen.getByRole("spinbutton", { name: "小时" });
  const minuteWheel = screen.getByRole("spinbutton", { name: "分钟" });
  fireEvent.keyDown(hourWheel, { key: "Home" });
  for (let index = 0; index < hour; index += 1) {
    fireEvent.keyDown(hourWheel, { key: "ArrowDown" });
  }
  fireEvent.keyDown(minuteWheel, { key: "Home" });
  for (let index = 0; index < Math.floor(minute / 5); index += 1) {
    fireEvent.keyDown(minuteWheel, { key: "PageDown" });
  }
  for (let index = 0; index < minute % 5; index += 1) {
    fireEvent.keyDown(minuteWheel, { key: "ArrowDown" });
  }
  fireEvent.keyDown(minuteWheel, { key: "Enter" });
}

function setInterval(hours: number, minutes: number) {
  fireEvent.click(screen.getByRole("button", { name: "提醒间隔" }));
  const hourWheel = screen.getByRole("spinbutton", { name: "间隔小时" });
  const minuteWheel = screen.getByRole("spinbutton", { name: "间隔分钟" });
  fireEvent.keyDown(hourWheel, { key: "Home" });
  for (let index = 0; index < hours; index += 1) {
    fireEvent.keyDown(hourWheel, { key: "ArrowDown" });
  }
  fireEvent.keyDown(minuteWheel, { key: "Home" });
  for (let index = 0; index < Math.floor(minutes / 5); index += 1) {
    fireEvent.keyDown(minuteWheel, { key: "PageDown" });
  }
  for (let index = 0; index < minutes % 5; index += 1) {
    fireEvent.keyDown(minuteWheel, { key: "ArrowDown" });
  }
  fireEvent.keyDown(minuteWheel, { key: "Enter" });
}

describe("统一事项编辑器", () => {
  it("默认只展示创建事项需要的核心字段", () => {
    const { container } = render(<UnifiedItemEditor {...makeProps()} />);

    expect(screen.getByRole("dialog", { name: "新建提醒" })).toBeInTheDocument();
    expect(screen.getByLabelText("事项名称")).toBeInTheDocument();
    expect(screen.getByLabelText("日期")).toBeInTheDocument();
    expect(screen.getByLabelText("提醒时间")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "仅一次" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "添加持续时间" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "添加备注" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "备注" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "更多设置" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    const leadingIcons = container.querySelectorAll(".editor-leading-icon");
    expect(leadingIcons).toHaveLength(4);
    leadingIcons.forEach((icon) => {
      expect(icon).toHaveAttribute("width", "16");
      expect(icon).toHaveAttribute("height", "16");
    });
    expect(container.querySelector(".once-time-layout")?.children).toHaveLength(4);
  });

  it("重复事项的单次提醒时间使用右对齐布局", () => {
    const { container } = render(<UnifiedItemEditor {...makeProps()} />);
    fireEvent.click(screen.getByRole("button", { name: "每天" }));

    const repeatedRow = container.querySelector(".repeated-time-row");
    expect(repeatedRow).toBeInTheDocument();
    expect(repeatedRow?.querySelector(".time-field .time-wheel-trigger")).toBeInTheDocument();
    expect(container.querySelector(".once-time-layout")).not.toBeInTheDocument();
  });

  it("空标题会内联报错且不会提交", async () => {
    const props = makeProps();
    render(<UnifiedItemEditor {...props} />);

    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("请输入事项名称");
    expect(props.onSaveReminder).not.toHaveBeenCalled();
    expect(props.onSaveItem).not.toHaveBeenCalled();
  });

  it("默认保存为单次时间点提醒", async () => {
    const props = makeProps();
    render(<UnifiedItemEditor {...props} />);
    fireEvent.change(screen.getByLabelText("事项名称"), { target: { value: "交水费" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => expect(props.onSaveReminder).toHaveBeenCalledTimes(1));
    expect(props.onSaveReminder.mock.calls[0][0]).toMatchObject({
      title: "交水费",
      schedule: { kind: "once" },
    });
    expect(props.onSaveItem).not.toHaveBeenCalled();
  });

  it("添加持续时间后保存为日程", async () => {
    const props = makeProps();
    render(<UnifiedItemEditor {...props} />);
    fireEvent.change(screen.getByLabelText("事项名称"), { target: { value: "整理资料" } });
    fireEvent.click(screen.getByRole("button", { name: "添加持续时间" }));
    expect(screen.getByRole("group", { name: "持续时间选择" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => expect(props.onSaveItem).toHaveBeenCalledTimes(1));
    const saved = props.onSaveItem.mock.calls[0][0];
    expect(saved.title).toBe("整理资料");
    expect(saved.endAt - saved.startAt).toBe(60 * 60_000);
    expect(props.onSaveReminder).not.toHaveBeenCalled();
  });

  it("自定义持续时间使用小时和分钟并提交总分钟数", async () => {
    const props = makeProps();
    render(<UnifiedItemEditor {...props} />);
    fireEvent.change(screen.getByLabelText("事项名称"), { target: { value: "深度工作" } });
    fireEvent.click(screen.getByRole("button", { name: "添加持续时间" }));
    fireEvent.click(screen.getByRole("button", { name: "自定义" }));
    fireEvent.change(screen.getByLabelText("自定义小时"), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("自定义分钟"), { target: { value: "30" } });
    expect(screen.getByLabelText("自定义小时").parentElement).toHaveTextContent("小时");
    expect(screen.getByLabelText("自定义分钟").parentElement).toHaveTextContent("分钟");
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => expect(props.onSaveItem).toHaveBeenCalledTimes(1));
    const saved = props.onSaveItem.mock.calls[0][0];
    expect(saved.endAt - saved.startAt).toBe(150 * 60_000);
  });

  it("跨天时自动计算只读预计结束时间", () => {
    render(<UnifiedItemEditor {...makeProps()} />);
    setWheelTime("提醒时间", 23, 30);
    fireEvent.click(screen.getByRole("button", { name: "添加持续时间" }));

    expect(screen.getByText("预计结束于 2099-01-06 00:30")).toBeInTheDocument();
    expect(screen.queryByLabelText("结束日期")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("结束时间")).not.toBeInTheDocument();
  });

  it("自定义持续时间不能为零", async () => {
    const props = makeProps();
    render(<UnifiedItemEditor {...props} />);
    fireEvent.change(screen.getByLabelText("事项名称"), { target: { value: "无效事项" } });
    fireEvent.click(screen.getByRole("button", { name: "添加持续时间" }));
    fireEvent.click(screen.getByRole("button", { name: "自定义" }));
    fireEvent.change(screen.getByLabelText("自定义小时"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("自定义分钟"), { target: { value: "0" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("持续时间必须大于 0");
    expect(props.onSaveItem).not.toHaveBeenCalled();
  });

  it("编辑旧日程时从开始和结束时间恢复持续时间", () => {
    const startAt = new Date(2099, 0, 5, 10, 0).getTime();
    const item: ScheduledItem = {
      id: "item-1",
      title: "旧日程",
      startAt,
      endAt: startAt + 150 * 60_000,
      notes: "",
      color: "#208bee",
      status: "scheduled",
      source: "one_off",
      createdAt: startAt,
      updatedAt: startAt,
    };

    render(<UnifiedItemEditor {...makeProps()} item={item} />);

    expect(screen.getByRole("button", { name: "自定义" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("自定义小时")).toHaveValue(2);
    expect(screen.getByLabelText("自定义分钟")).toHaveValue(30);
    expect(screen.getByText("预计结束于 2099-01-05 12:30")).toBeInTheDocument();
  });

  it("重复规则隐藏主日期，并在更多设置里提供开始与结束日期", () => {
    const { container } = render(<UnifiedItemEditor {...makeProps()} />);

    for (const repeat of ["每天", "工作日", "每周"]) {
      fireEvent.click(screen.getByRole("button", { name: repeat }));
      expect(screen.queryByLabelText("日期")).not.toBeInTheDocument();
      expect(screen.queryByLabelText("开始日期")).not.toBeInTheDocument();
    }
    fireEvent.click(screen.getByRole("button", { name: "更多设置" }));
    expect(screen.getByLabelText("开始日期")).toHaveAttribute("aria-haspopup", "dialog");
    expect(screen.getByLabelText("结束日期")).toHaveAttribute("aria-haspopup", "dialog");
    expect(container.querySelector('input[type="date"]')).not.toBeInTheDocument();
  });

  it("每周默认今天并保存用户追加的星期", async () => {
    const props = makeProps();
    render(<UnifiedItemEditor {...props} />);
    fireEvent.change(screen.getByLabelText("事项名称"), { target: { value: "周会" } });
    fireEvent.click(screen.getByRole("button", { name: "每周" }));

    const initialDay = new Date().getDay();
    const extraDay = initialDay === 2 ? 3 : 2;
    const extraLabel = extraDay === 2 ? "周二" : "周三";
    fireEvent.click(screen.getByRole("button", { name: extraLabel }));
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => expect(props.onSaveReminder).toHaveBeenCalledTimes(1));
    expect(props.onSaveReminder.mock.calls[0][0].schedule).toMatchObject({
      kind: "weekly",
      weekdays: expect.arrayContaining([initialDay, extraDay]),
    });
  });

  it("每天的多次提醒只展开时间窗口与间隔并保存重复类别", async () => {
    const props = makeProps();
    render(<UnifiedItemEditor {...props} />);
    fireEvent.change(screen.getByLabelText("事项名称"), { target: { value: "喝水" } });
    fireEvent.click(screen.getByRole("button", { name: "每天" }));
    fireEvent.click(screen.getByRole("button", { name: "多次" }));

    expect(screen.getByLabelText("多次提醒设置")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "添加持续时间" })).not.toBeInTheDocument();
    setInterval(1, 37);
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => expect(props.onSaveReminder).toHaveBeenCalledTimes(1));
    expect(props.onSaveReminder.mock.calls[0][0]).toMatchObject({
      title: "喝水",
      schedule: {
        kind: "interval",
        windowStart: "09:00",
        windowEnd: "18:00",
        intervalMinutes: 97,
        weekdays: [0, 1, 2, 3, 4, 5, 6],
        repeatKind: "daily",
      },
    });
  });

  it("重复事项可从持续时间直接切换为多次提醒", () => {
    render(<UnifiedItemEditor {...makeProps()} />);
    fireEvent.click(screen.getByRole("button", { name: "添加持续时间" }));
    fireEvent.click(screen.getByRole("button", { name: "每周" }));

    expect(screen.getByRole("button", { name: "一次" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("持续时间")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "多次" }));

    expect(screen.queryByLabelText("持续时间")).not.toBeInTheDocument();
    expect(screen.getByLabelText("多次提醒设置")).toBeInTheDocument();
  });

  it("更多设置按需展示颜色、声音和重复结束日期", () => {
    render(<UnifiedItemEditor {...makeProps()} />);
    fireEvent.click(screen.getByRole("button", { name: "每天" }));
    fireEvent.click(screen.getByRole("button", { name: "更多设置" }));

    expect(screen.getByLabelText("开始日期")).toBeInTheDocument();
    expect(screen.getByLabelText("结束日期")).toBeInTheDocument();
    expect(screen.getByLabelText("颜色")).toBeInTheDocument();
    expect(screen.getByLabelText("声音")).toBeInTheDocument();
  });

  it("编辑旧的间隔提醒时保留原有适用星期", async () => {
    const props = makeProps();
    const reminder: PointReminderDefinition = {
      id: "reminder-1",
      title: "工作日喝水",
      notes: "",
      color: "#208bee",
      enabled: true,
      soundMode: "inherit",
      schedule: {
        kind: "interval",
        startDate: "2099-01-05",
        windowStart: "09:00",
        windowEnd: "18:00",
        intervalMinutes: 120,
        weekdays: [1, 2, 3, 4, 5],
        endDate: null,
      },
      createdAt: futureDate.getTime(),
      updatedAt: futureDate.getTime(),
      archivedAt: null,
    };
    render(<UnifiedItemEditor {...props} reminder={reminder} />);
    expect(screen.getByRole("button", { name: "工作日" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "多次" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "周一" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "周日" })).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => expect(props.onSaveReminder).toHaveBeenCalledTimes(1));
    expect(props.onSaveReminder.mock.calls[0][0].schedule).toMatchObject({
      kind: "interval",
      weekdays: [1, 2, 3, 4, 5],
      repeatKind: "weekdays",
    });
  });

  it("自定义工作日与每周多次提醒分别保存并可恢复", async () => {
    const props = makeProps();
    render(<UnifiedItemEditor {...props} />);
    fireEvent.change(screen.getByLabelText("事项名称"), { target: { value: "轮班提醒" } });
    fireEvent.click(screen.getByRole("button", { name: "工作日" }));
    fireEvent.click(screen.getByRole("button", { name: "周一" }));
    fireEvent.click(screen.getByRole("button", { name: "周六" }));
    fireEvent.click(screen.getByRole("button", { name: "多次" }));
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    await waitFor(() => expect(props.onSaveReminder).toHaveBeenCalledTimes(1));
    const saved = props.onSaveReminder.mock.calls[0][0];
    expect(saved.schedule).toMatchObject({
      kind: "interval",
      weekdays: [2, 3, 4, 5, 6],
      repeatKind: "weekdays",
    });

    const reminder: PointReminderDefinition = {
      id: "saved-reminder",
      ...saved,
      createdAt: futureDate.getTime(),
      updatedAt: futureDate.getTime(),
      archivedAt: null,
    };
    const editedProps = makeProps();
    render(<UnifiedItemEditor {...editedProps} reminder={reminder} />);
    expect(screen.getAllByRole("button", { name: "工作日" }).at(-1)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getAllByRole("button", { name: "周一" }).at(-1)).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    expect(screen.getAllByRole("button", { name: "周六" }).at(-1)).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });

  it("编辑重复日程时仍要求选择修改范围", async () => {
    const props = makeProps();
    const startAt = futureDate.getTime();
    const series: ScheduleSeries = {
      id: "series-1",
      title: "每日复盘",
      notes: "",
      color: "#208bee",
      firstStartAt: startAt,
      durationMinutes: 60,
      repeat: { kind: "daily" },
      endDate: null,
      enabled: true,
      nextStartAt: startAt,
      createdAt: startAt,
      updatedAt: startAt,
      archivedAt: null,
    };
    render(<UnifiedItemEditor {...props} series={series} originalStartAt={startAt} />);

    fireEvent.click(screen.getByRole("button", { name: "保存" }));
    expect(screen.getByRole("alertdialog", { name: "修改重复日程的应用范围" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("radio", { name: /仅本次/ }));
    expect(props.onSaveSeriesOccurrence).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "确认修改" }));

    await waitFor(() => expect(props.onSaveSeriesOccurrence).toHaveBeenCalledTimes(1));
    expect(props.onSaveSeriesOccurrence.mock.calls[0][0]).toMatchObject({
      seriesId: "series-1",
      scope: "onlyThis",
    });
  });

  it("后端传输异常显示中文提示并保留日志", async () => {
    const props = makeProps();
    props.onSaveReminder.mockRejectedValueOnce(
      new Error("invalid args 'input': missing field 'start_date'"),
    );
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<UnifiedItemEditor {...props} />);
    fireEvent.change(screen.getByLabelText("事项名称"), { target: { value: "测试错误" } });
    fireEvent.click(screen.getByRole("button", { name: "保存" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("保存失败，请稍后重试");
    expect(screen.queryByText(/invalid args/)).not.toBeInTheDocument();
    expect(log).toHaveBeenCalledWith("保存事项失败", expect.any(Error));
    log.mockRestore();
  });
});
