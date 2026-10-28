/**
 * Asking before something cannot be undone by pressing a key.
 *
 * Obsidian has no confirmation primitive, so this is a small one. Deliberately plain: the
 * destructive button is not the default, and the text says what will actually happen rather
 * than asking "are you sure".
 */

import { Modal, Setting, type App } from "obsidian";

export interface ConfirmOptions {
	title: string;
	body: string;
	/** The destructive button's label. */
	confirmText: string;
	onConfirm: () => void;
}

export class ConfirmModal extends Modal {
	private readonly options: ConfirmOptions;

	constructor(app: App, options: ConfirmOptions) {
		super(app);
		this.options = options;
	}

	override onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();

		contentEl.createEl("h3", { text: this.options.title });
		contentEl.createEl("p", { text: this.options.body });

		new Setting(contentEl)
			.addButton((button) =>
				// Cancel first and focused, so a stray Return does nothing.
				button
					.setButtonText("Cancel")
					.setCta()
					.onClick(() => this.close()),
			)
			.addButton((button) =>
				button
					.setButtonText(this.options.confirmText)
					.setDestructive()
					.setCta()
					.onClick(() => {
						this.close();
						this.options.onConfirm();
					}),
			);
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}

/** A one-field prompt: type a new name, press Rename. */
export class RenameModal extends Modal {
	private readonly title: string;
	private readonly initial: string;
	private readonly onSubmit: (name: string) => void;
	private value: string;

	constructor(app: App, options: { title: string; initial: string; onSubmit: (name: string) => void }) {
		super(app);
		this.title = options.title;
		this.initial = options.initial;
		this.value = options.initial;
		this.onSubmit = options.onSubmit;
	}

	override onOpen(): void {
		const { contentEl } = this;
		contentEl.empty();
		contentEl.createEl("h3", { text: this.title });

		const input = contentEl.createEl("input", { cls: "reader-url-input", type: "text" });
		input.value = this.initial;
		input.addEventListener("input", () => (this.value = input.value));
		input.addEventListener("keydown", (event) => {
			if (event.key !== "Enter") return;
			event.preventDefault();
			this.submit();
		});

		new Setting(contentEl)
			.addButton((button) => button.setButtonText("Cancel").onClick(() => this.close()))
			.addButton((button) => button.setButtonText("Rename").setCta().onClick(() => this.submit()));

		// Select the stem so typing replaces the name but the caret is already in the field.
		window.setTimeout(() => {
			input.focus();
			input.select();
		}, 0);
	}

	private submit(): void {
		const name = this.value.trim();
		this.close();
		if (name !== "") this.onSubmit(name);
	}

	override onClose(): void {
		this.contentEl.empty();
	}
}
