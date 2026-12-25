// @vitest-environment jsdom
import { act, useEffect, useRef } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  saved: 'saved',
  original: 'base',
  save: { isPending: false, mutateAsync: vi.fn() },
}))

vi.mock('@/hooks/useTasks', () => ({
  useTaskFile: () => ({
    data: { kind: 'text', content: mocks.saved, mime: 'text/plain', size: mocks.saved.length, tooLarge: false },
    isLoading: false,
    isError: false,
    error: null,
  }),
  useSaveTaskFile: () => mocks.save,
  useGitFile: (_taskId: string, _path: string, _ref: string, enabled = true) =>
    enabled
      ? { data: { content: mocks.original, binary: false, tooLarge: false }, isLoading: false, error: null }
      : { data: undefined, isLoading: false, error: null },
}))
vi.mock('@/components/tasks/editorActions', () => ({ useEditorActions: () => null }))
vi.mock('@/components/tasks/fileBits', () => ({ Breadcrumbs: () => null }))
vi.mock('@/lib/toast', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
vi.mock('@/components/tasks/CodeEditor', () => ({
  default: (props: { value: string; onChange: (value: string) => void }) => (
    <textarea data-testid="file-editor" value={props.value} onChange={(event) => props.onChange(event.target.value)} />
  ),
}))
vi.mock('@/components/tasks/DiffCodeEditor', () => ({
  // Like Monaco: a changed `modified` prop updates the model and fires onChange.
  default: function MockDiffCodeEditor(props: { modified: string; onChange: (value: string) => void; onSave: () => void }) {
    const previous = useRef(props.modified)
    const onChange = useRef(props.onChange)
    onChange.current = props.onChange
    useEffect(() => {
      if (previous.current === props.modified) return
      previous.current = props.modified
      onChange.current(props.modified)
    }, [props.modified])
    return (
      <textarea
        data-testid="diff-editor"
        value={props.modified}
        onChange={(event) => props.onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 's' && event.metaKey) props.onSave()
        }}
      />
    )
  },
}))

const { default: FileViewer } = await import('../src/components/tasks/FileViewer')
const { default: DiffViewer } = await import('../src/components/tasks/DiffViewer')

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  URL.createObjectURL = vi.fn(() => 'blob:test')
  URL.revokeObjectURL = vi.fn()
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  mocks.saved = 'saved'
  mocks.original = 'base'
  mocks.save = { isPending: false, mutateAsync: vi.fn() }
})
afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const type = (editor: HTMLTextAreaElement, value: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(editor, value)
    editor.dispatchEvent(new Event('input', { bubbles: true }))
  })

const button = (label: string) => [...container.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === label)

describe('Editor views', () => {
  test('FileViewer keeps text typed while a save is pending and stays dirty', async () => {
    let finishSave!: () => void
    mocks.save.mutateAsync.mockReturnValue(new Promise<void>((resolve) => (finishSave = resolve)))
    await act(async () => {
      root.render(<FileViewer taskId="t1" path="a.txt" readOnly={false} active onDirtyChange={() => {}} />)
    })
    await vi.waitFor(() => expect(container.querySelector('[data-testid="file-editor"]')).toBeTruthy())
    const editor = container.querySelector('[data-testid="file-editor"]') as HTMLTextAreaElement
    await type(editor, 'first edit')
    await act(async () => {
      button('Save')!.click()
    })
    expect(mocks.save.mutateAsync).toHaveBeenCalledWith({ path: 'a.txt', content: 'first edit' })
    await type(editor, 'typed during save')
    await act(async () => {
      finishSave()
    })
    expect(editor.value).toBe('typed during save')
    expect(button('Save')).toBeTruthy()
  })

  test('DiffViewer Revert restores the saved text without leaving a ghost draft', async () => {
    const renderDiff = () =>
      act(async () => {
        root.render(
          <DiffViewer taskId="t1" path="a.txt" side="working" readOnly={false} active onDirtyChange={() => {}} onOpenFile={() => {}} />,
        )
      })
    await renderDiff()
    await vi.waitFor(() => expect(container.querySelector('[data-testid="diff-editor"]')).toBeTruthy())
    const editor = container.querySelector('[data-testid="diff-editor"]') as HTMLTextAreaElement
    expect(editor.value).toBe('saved')
    await type(editor, 'edited')
    expect(button('Revert')).toBeTruthy()
    await act(async () => {
      button('Revert')!.click()
    })
    expect(editor.value).toBe('saved')
    // External saved updates then show through (no stale draft kept).
    mocks.saved = 'newer from agent'
    await renderDiff()
    expect(editor.value).toBe('newer from agent')
    mocks.saved = 'newer still'
    await renderDiff()
    expect(editor.value).toBe('newer still')
    expect(button('Save')).toBeFalsy()
  })

  test('FileViewer Revert restores the saved text', async () => {
    await act(async () => {
      root.render(<FileViewer taskId="t1" path="a.txt" readOnly={false} active onDirtyChange={() => {}} />)
    })
    await vi.waitFor(() => expect(container.querySelector('[data-testid="file-editor"]')).toBeTruthy())
    const editor = container.querySelector('[data-testid="file-editor"]') as HTMLTextAreaElement
    await type(editor, 'changed')
    await act(async () => {
      button('Revert')!.click()
    })
    expect(editor.value).toBe('saved')
  })

  test('DiffViewer keeps text typed while a save is pending and stays dirty', async () => {
    let finishSave!: () => void
    mocks.save.mutateAsync.mockReturnValue(new Promise<void>((resolve) => (finishSave = resolve)))
    await act(async () => {
      root.render(
        <DiffViewer taskId="t1" path="a.txt" side="working" readOnly={false} active onDirtyChange={() => {}} onOpenFile={() => {}} />,
      )
    })
    await vi.waitFor(() => expect(container.querySelector('[data-testid="diff-editor"]')).toBeTruthy())
    const editor = container.querySelector('[data-testid="diff-editor"]') as HTMLTextAreaElement
    await type(editor, 'first edit')
    await act(async () => {
      button('Save')!.click()
    })
    expect(mocks.save.mutateAsync).toHaveBeenCalledWith({ path: 'a.txt', content: 'first edit' })
    await type(editor, 'typed during save')
    await act(async () => {
      finishSave()
    })
    expect(editor.value).toBe('typed during save')
    expect(button('Save')).toBeTruthy()
  })
})
