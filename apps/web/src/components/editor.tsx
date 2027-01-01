"use client";
import type { Editor } from "@tiptap/react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Markdown } from "@tiptap/markdown";
import { TaskItem, TaskList } from "@tiptap/extension-list";
import { Placeholder } from "@tiptap/extensions";
import { Bold, Code, Heading2, Italic, Link2, List, ListOrdered, ListTodo, SquareCode } from "lucide-react";
import { useEffect, useRef } from "react";
import { cx } from "./ui";

export const baseExtensions = (placeholder: string) => [
  TaskList,
  TaskItem.configure({ nested: true }),
  Placeholder.configure({ placeholder }),
  Markdown,
];

export function Toolbar({ editor, extra }: { editor: Editor; extra?: React.ReactNode }) {
  const tools = [
    ["Heading", Heading2, () => editor.chain().focus().toggleHeading({ level: 2 }).run(), "heading"],
    ["Bold", Bold, () => editor.chain().focus().toggleBold().run(), "bold"],
    ["Italic", Italic, () => editor.chain().focus().toggleItalic().run(), "italic"],
    ["Code", Code, () => editor.chain().focus().toggleCode().run(), "code"],
    ["Bulleted list", List, () => editor.chain().focus().toggleBulletList().run(), "bulletList"],
    ["Numbered list", ListOrdered, () => editor.chain().focus().toggleOrderedList().run(), "orderedList"],
    ["Checklist", ListTodo, () => editor.chain().focus().toggleTaskList().run(), "taskList"],
    ["Code block", SquareCode, () => editor.chain().focus().toggleCodeBlock().run(), "codeBlock"],
    [
      "Link",
      Link2,
      () => {
        if (editor.isActive("link")) return void editor.chain().focus().unsetLink().run();
        const url = window.prompt("Link address (https://…)");
        if (url && /^(https?:|mailto:)/i.test(url))
          editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
      },
      "link",
    ],
  ] as const;
  return (
    <div className="flex flex-wrap gap-0.5" role="toolbar" aria-label="Formatting">
      {tools.map(([label, Icon, run, mark]) => (
        <button
          key={label}
          type="button"
          aria-label={label}
          title={label}
          aria-pressed={editor.isActive(mark)}
          onClick={run}
          className={cx("btn btn-ghost btn-icon h-7! w-7!", editor.isActive(mark) && "text-accent!")}
        >
          <Icon size={14} />
        </button>
      ))}
      {extra}
    </div>
  );
}

/** Rich text stored as Markdown, saved when focus leaves. */
export function MarkdownField({
  value,
  onSave,
  readOnly,
  placeholder,
}: {
  value: string;
  onSave: (md: string) => void;
  readOnly?: boolean;
  placeholder: string;
}) {
  const latest = useRef({ value, onSave });
  latest.current = { value, onSave };
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ link: { openOnClick: false, protocols: ["http", "https", "mailto"] } }),
      ...baseExtensions(placeholder),
    ],
    content: value,
    contentType: "markdown",
    editable: !readOnly,
    immediatelyRender: false,
    editorProps: { attributes: { class: "prose-editor min-h-20 px-3 py-2", "aria-label": "Description" } },
    onBlur: ({ editor, event }) => {
      if ((event.relatedTarget as HTMLElement | null)?.closest('[role="toolbar"]')) return;
      const md = editor.getMarkdown();
      if (md.trim() !== latest.current.value.trim()) latest.current.onSave(md);
    },
  });
  // Pick up edits from teammates while this one is not being typed in.
  useEffect(() => {
    if (editor && !editor.isFocused && editor.getMarkdown().trim() !== value.trim())
      editor.commands.setContent(value, { contentType: "markdown" });
  }, [value, editor]);
  if (!editor) return <div className="skeleton h-20" />;
  return (
    <div className="rounded-md border border-line focus-within:border-line-strong">
      {!readOnly && (
        <div className="border-b border-line px-1 py-0.5">
          <Toolbar editor={editor} />
        </div>
      )}
      <EditorContent editor={editor} />
    </div>
  );
}
