import * as clackPrompt from "@clack/prompts";
import { taskRegistry, type SetupTask } from "./tasks/registry.js";
import { githubTask } from "./tasks/github.js";
import { configureGitIdentity } from "./tasks/git.js";

type TaskOutcome = "ran" | "skipped" | "failed";

/** Wraps text in a mauve background band, matching the statusline's Catppuccin Macchiato palette. */
function banner(text: string): string {
	const bg = "\x1b[48;2;198;160;246m";
	const fg = "\x1b[38;2;36;39;58m";
	const reset = "\x1b[0m";
	return `${bg}${fg} ${text} ${reset}`;
}

/** Unwraps a clack prompt result, exiting cleanly on cancel. Tasks use orThrow instead so the retry menu can catch it. */
function exitOnCancel<T>(value: T): Exclude<T, symbol> {
	if (clackPrompt.isCancel(value)) {
		clackPrompt.cancel("Setup aborted");
		process.exit(0);
	}
	return value as Exclude<T, symbol>;
}

async function runTask(task: SetupTask): Promise<TaskOutcome> {
	for (;;) {
		try {
			await task.run();
			return "ran";
		} catch (err) {
			clackPrompt.log.error(err instanceof Error ? err.message : String(err));

			const choice = exitOnCancel(
				await clackPrompt.select({
					message: `${task.label} failed. What now?`,
					options: [
						{ value: "retry", label: "Retry" },
						{ value: "skip", label: "Skip and continue" },
						{ value: "abort", label: "Abort setup" },
					],
				}),
			);

			if (choice === "retry") continue;
			if (choice === "skip") return "failed";

			clackPrompt.cancel("Setup aborted");
			process.exit(0);
		}
	}
}

async function guidedSetup(outcomes: Map<string, TaskOutcome>): Promise<void> {
	const selected = exitOnCancel(
		await clackPrompt.multiselect({
			message: "Select setup tasks to run",
			options: taskRegistry.map((task) => ({
				value: task.id,
				label: task.label,
				hint: task.hint,
			})),
			initialValues: taskRegistry.map((task) => task.id),
			required: false,
		}),
	);

	const selectedIds = new Set(selected);

	for (const task of taskRegistry) {
		if (!selectedIds.has(task.id)) {
			outcomes.set(task.id, "skipped");
			continue;
		}
		outcomes.set(task.id, await runTask(task));
	}
}

async function pickTasks(outcomes: Map<string, TaskOutcome>): Promise<void> {
	for (;;) {
		const choice = exitOnCancel(
			await clackPrompt.select({
				message: "Pick a task to run",
				options: [
					...taskRegistry.map((task) => ({
						value: task.id,
						label: task.label,
						hint: task.hint,
					})),
					{ value: "__exit", label: "Done — return to summary" },
				],
			}),
		);

		if (choice === "__exit") return;

		const task = taskRegistry.find((t) => t.id === choice);
		if (!task) continue;

		outcomes.set(task.id, await runTask(task));
	}
}

const MANUAL_STEPS = [
	"- iTerm: profile font FiraCode Nerd Font, Solarized Dark, Natural Text Editing keys",
	"- AltTab: hide space labels, hide status icons",
	"- Chrome: install Bitwarden, Wappalyzer, AdBlock, Tabliss, ColorPick Eyedropper",
	"- Flycut: set Clippings remember to 40",
	"- codiff: run 'Codiff > Install Terminal Helper' from the app menu",
	"- VSCode: copy vscode-config.json into your settings.json",
].join("\n");

const gitIdentityTask: SetupTask = {
	id: "git-identity",
	label: "Git identity",
	hint: "email, name, display name",
	run: configureGitIdentity,
};

function printOutro(outcomes: Map<string, TaskOutcome>): void {
	if (outcomes.size > 0) {
		const counts = { ran: 0, skipped: 0, failed: 0 };
		for (const outcome of outcomes.values()) counts[outcome]++;

		clackPrompt.note(MANUAL_STEPS, "Manual configuration");
		clackPrompt.outro(
			`Setup complete — ${counts.ran} ran, ${counts.skipped} skipped, ${counts.failed} failed`,
		);
	} else {
		clackPrompt.outro("Ta ta for now! ✨");
	}
}

async function main() {
	clackPrompt.intro(banner("🧙 Mr James Watts Premium Install 🧙"));

	for (;;) {
		const mode = exitOnCancel(
			await clackPrompt.select({
				message: "What do you want to do?",
				options: [
					{
						value: "guided",
						label: "Guided setup",
						hint: "runs everything in recommended order",
					},
					{ value: "pick", label: "Pick individual tasks" },
					{
						value: "github-clone",
						label: "Clone GitHub user's repos",
						hint: "independent of setup — run anytime",
					},
					{
						value: "git-identity",
						label: "Reconfigure git identity",
						hint: "independent of setup — run anytime",
					},
					{ value: "exit", label: "Exit" },
				],
			}),
		);

		if (mode === "exit") {
			clackPrompt.outro("Ta ta for now! ✨");
			return;
		}

		if (mode === "github-clone") {
			await runTask(githubTask);
			continue;
		}

		if (mode === "git-identity") {
			await runTask(gitIdentityTask);
			continue;
		}

		const outcomes = new Map<string, TaskOutcome>();

		if (mode === "guided") {
			await guidedSetup(outcomes);
		} else {
			await pickTasks(outcomes);
		}

		printOutro(outcomes);
		return;
	}
}

void main();
