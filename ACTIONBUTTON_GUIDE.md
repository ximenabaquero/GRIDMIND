# ActionButton & ActionButtonGroup - Developer Guide

## Quick Start

### Using ActionButton

```tsx
import { ActionButton } from "@/app/components/ActionButton";

// Simple primary action
<ActionButton
  type="primary"
  label="Save changes"
  onClick={handleSave}
  fullWidth
/>

// With disabled state and explanation
<ActionButton
  type="primary"
  label="Complete task"
  onClick={handleComplete}
  disabled={!isValid}
  disabledReason={!isValid ? "Add at least one item" : undefined}
  fullWidth
/>

// Loading state during async operation
<ActionButton
  type="primary"
  label="Save"
  onClick={handleSave}
  state={isSaving ? "loading" : "idle"}
/>

// Secondary action (optional)
<ActionButton
  type="secondary"
  label="Skip this step"
  onClick={handleSkip}
/>

// Destructive action
<ActionButton
  type="destructive"
  label="Delete entry"
  onClick={handleDelete}
/>

// Hidden (conditionally render)
<ActionButton
  type="secondary"
  label="Advanced option"
  hidden={!showAdvanced}
/>
```

### Using ActionButtonGroup

```tsx
import { ActionButtonGroup } from "@/app/components/ActionButtonGroup";

// With constraint message
<ActionButtonGroup
  constraintMessage="You need to add 1 more item before completing"
  layout="horizontal"
>
  <div className="flex-1">
    <ActionButton type="primary" label="Done" fullWidth />
  </div>
  <ActionButton type="secondary" label="Back" />
</ActionButtonGroup>

// Vertical layout
<ActionButtonGroup layout="vertical">
  <ActionButton type="primary" label="Save" fullWidth />
  <ActionButton type="secondary" label="Cancel" fullWidth />
</ActionButtonGroup>
```

---

## ActionButton Props

```typescript
interface ActionButtonProps {
  // Styling
  type: "primary" | "secondary" | "destructive" | "hidden";
  size?: "sm" | "md" | "lg";
  fullWidth?: boolean;
  
  // Content
  label: string;
  icon?: string;  // Emoji or icon string
  
  // Behavior
  onClick?: () => void;
  
  // State management
  state?: "idle" | "loading" | "success" | "error";
  disabled?: boolean;
  
  // KEY: Always show WHY disabled
  disabledReason?: string;
  
  // Legacy (use state instead)
  loading?: boolean;
  
  // Visibility
  hidden?: boolean;
}
```

---

## ActionButtonGroup Props

```typescript
interface ActionButtonGroupProps {
  children: ReactNode;
  layout?: "horizontal" | "vertical";  // Default: horizontal
  constraintMessage?: string;  // Shows above buttons if provided
}
```

---

## Type System

```typescript
type ActionType = "primary" | "secondary" | "destructive" | "hidden";
type ButtonState = "idle" | "loading" | "success" | "error";
```

### ActionType Meanings

- **primary**: Main action for this context (full width, bold color)
- **secondary**: Optional action (smaller, muted color, can be reordered)
- **destructive**: Dangerous action (red, extra confirmation)
- **hidden**: Not rendered (use for conditional actions)

### ButtonState Meanings

- **idle**: Ready to click (normal appearance)
- **loading**: Async operation in progress (spinner, disabled)
- **success**: Operation completed successfully (check mark, confirmation)
- **error**: Operation failed (error icon, error color)

---

## Patterns & Best Practices

### Pattern 1: Loading → Success → Auto-close

```tsx
const [buttonState, setButtonState] = useState<ButtonState>("idle");

const handleSave = async () => {
  setButtonState("loading");
  
  try {
    await saveToDatabase();
    setButtonState("success");
    setTimeout(() => closeModal(), 3000); // Auto-close after 3s
  } catch (err) {
    setButtonState("error");
    setTimeout(() => setButtonState("idle"), 3000);
  }
};

return (
  <ActionButton
    type="primary"
    label="Save"
    onClick={handleSave}
    state={buttonState}
    fullWidth
  />
);
```

### Pattern 2: Constraint-Based Disable

```tsx
const canComplete = items.length > 0 && isValid;

return (
  <ActionButtonGroup
    constraintMessage={
      !canComplete ? "Add at least one item" : undefined
    }
  >
    <div className="flex-1">
      <ActionButton
        type="primary"
        label="Complete"
        onClick={handleComplete}
        disabled={!canComplete}
        disabledReason={!canComplete ? "Add at least one item" : undefined}
        fullWidth
      />
    </div>
  </ActionButtonGroup>
);
```

### Pattern 3: Power User Secondary Actions

```tsx
return (
  <ActionButtonGroup>
    <div className="flex-1">
      <ActionButton
        type="primary"
        label="Save & complete"
        onClick={handleComplete}
        fullWidth
      />
    </div>
    
    {/* Optional "power user" actions */}
    <ActionButton
      type="secondary"
      label="Save only"
      onClick={handleSaveOnly}
    />
    <ActionButton
      type="secondary"
      label="Cancel"
      onClick={handleCancel}
    />
  </ActionButtonGroup>
);
```

### Pattern 4: Conditional Button Visibility

```tsx
return (
  <ActionButtonGroup>
    <div className="flex-1">
      <ActionButton
        type="primary"
        label="Save"
        onClick={handleSave}
        fullWidth
      />
    </div>
    
    {/* Only show undo if there are changes */}
    <ActionButton
      type="secondary"
      label="Undo"
      onClick={handleUndo}
      hidden={!hasChanges}
    />
    
    {/* Show destructive only if editing existing */}
    <ActionButton
      type="destructive"
      label="Delete"
      onClick={handleDelete}
      hidden={!isEditing}
    />
  </ActionButtonGroup>
);
```

---

## Color Palette

```typescript
// PRIMARY (Violet)
base:     "bg-violet-500 text-white hover:bg-violet-600"
disabled: "bg-gray-600 text-gray-300"
loading:  "bg-violet-400"

// SECONDARY (Muted)
base:     "bg-white/5 text-text-muted hover:bg-white/10"
disabled: "bg-white/2 text-text-muted/50"
loading:  "bg-white/8"

// DESTRUCTIVE (Red)
base:     "bg-red-500/15 text-red-400 hover:bg-red-500/25"
disabled: "bg-red-500/5 text-red-300/40"
loading:  "bg-red-500/10"
```

---

## Animations

### Button press
- Tap scale: 0.96 (satisfying press feedback)
- Transition time: 150ms

### State changes
- Content fade: 150ms (new icon/text appears)
- Spinner: Continuous rotation

### Disabled reason tooltip
- Fade in: 200ms
- Appears above button with warning color

---

## Accessibility

- Buttons have `focus-visible:ring-2` for keyboard navigation
- Tab order is semantic (primary before secondary)
- `disabled` prop properly disables interaction
- Loading state removes `onClick` handler (doubly safe)
- `disabledReason` is visible text (not tooltip, not hidden)

---

## Don't Do This ❌

```tsx
// ❌ Disabled without explanation
<ActionButton
  type="primary"
  label="Save"
  disabled={someCondition}
/>

// ❌ Misleading label
<ActionButton
  type="primary"
  label="Next"  // What does "next" do? Unclear
/>

// ❌ Too many primary buttons
<ActionButtonGroup>
  <ActionButton type="primary" label="Save" />
  <ActionButton type="primary" label="Delete" />
  <ActionButton type="primary" label="Share" />
</ActionButtonGroup>

// ❌ Hiding important actions
<ActionButton
  type="secondary"
  label="Delete forever"  // Should be destructive!
/>
```

---

## Do This ✅

```tsx
// ✅ Disabled with clear reason
<ActionButton
  type="primary"
  label="Save"
  disabled={!isValid}
  disabledReason={!isValid ? "Fill in all required fields" : undefined}
/>

// ✅ Explicit action label
<ActionButton
  type="primary"
  label="Save & complete"  // Clear what happens
/>

// ✅ One primary, rest secondary
<ActionButtonGroup>
  <div className="flex-1">
    <ActionButton type="primary" label="Save & complete" fullWidth />
  </div>
  <ActionButton type="secondary" label="Save only" />
  <ActionButton type="destructive" label="Delete" />
</ActionButtonGroup>

// ✅ Dangerous actions are destructive
<ActionButton
  type="destructive"
  label="Delete forever"
  onClick={handleDelete}
/>
```

---

## Testing Tips

```tsx
// Test disabled state with reason
render(
  <ActionButton
    disabled
    disabledReason="Minimum 5 items required"
  />
);
expect(screen.getByText(/Minimum 5 items required/)).toBeInTheDocument();

// Test state transitions
render(<ActionButton state="loading" />);
expect(screen.getByText("⏳")).toBeInTheDocument();

render(<ActionButton state="success" />);
expect(screen.getByText("✓")).toBeInTheDocument();

// Test visibility
render(<ActionButton hidden />);
expect(screen.queryByRole("button")).not.toBeInTheDocument();
```

---

## Migration Guide (From Old Code)

### Before
```tsx
<button
  onClick={handleSave}
  disabled={!isValid}
  className="flex-1 px-4 py-2 rounded-md font-medium text-sm bg-violet-500..."
>
  Save
</button>
```

### After
```tsx
<ActionButton
  type="primary"
  label="Save"
  onClick={handleSave}
  disabled={!isValid}
  disabledReason={!isValid ? "Fill all fields" : undefined}
  fullWidth
/>
```

Key improvements:
- Semantic type system (primary/secondary)
- Built-in state management
- Automatic styling (no className needed)
- Always shows constraint reason
- Animations included
