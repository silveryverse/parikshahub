---
name: ParikshaHub
description: Plain examination administration portal for staff and candidates.
colors:
  navy: "#17385b"
  page: "#fff"
  text: "#171717"
  link: "#0645ad"
  navigation: "#f3f3f3"
  control: "#eee"
  control-hover: "#ddd"
  control-text: "#111"
  disabled-text: "#555"
  hint: "#333"
  input-border: "#777"
  navigation-border: "#999"
  divider: "#aaa"
  focus: "#205fb2"
  error: "#9d1515"
typography:
  body:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  heading:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "28px"
    fontWeight: 700
    lineHeight: 1.5
  section-heading:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "23px"
    fontWeight: 700
    lineHeight: 1.5
  task-heading:
    fontFamily: "Arial, Helvetica, sans-serif"
    fontSize: "19px"
    fontWeight: 700
    lineHeight: 1.5
rounded:
  square: "0"
spacing:
  hint: "4px"
  compact: "8px"
  field: "14px"
  page-mobile: "16px"
  section: "20px"
  page: "24px"
components:
  button:
    backgroundColor: "{colors.control}"
    textColor: "{colors.control-text}"
    typography: "{typography.body}"
    rounded: "{rounded.square}"
    padding: "7px 15px"
  button-hover:
    backgroundColor: "{colors.control-hover}"
  button-disabled:
    backgroundColor: "{colors.control}"
    textColor: "{colors.disabled-text}"
  input:
    backgroundColor: "{colors.page}"
    typography: "{typography.body}"
    rounded: "{rounded.square}"
    padding: "7px 8px"
    width: "100%"
  navigation:
    backgroundColor: "{colors.navigation}"
    padding: "10px 24px"
  table-heading:
    backgroundColor: "{colors.control}"
    padding: "8px 10px"
---

# Design System: ParikshaHub

## Overview

**Creative North Star: "The Examination Office"**

A plain, compact examination portal following the user's classic government website brief. Clear headings, text navigation, labelled forms and bordered tables make examination operations easy to locate and read.

**Key Characteristics:**
- White page with navy headings.
- Underlined blue links and square grey controls.
- Flat, compact forms and tables.
- Visible keyboard focus and task-local errors.

## Colors

Navy identifies headings, the header rule and the current navigation item. Blue identifies links. Red identifies errors and is paired with explicit error text. White is the page and input surface; pale greys distinguish navigation, buttons and table headings. Mid-grey strokes separate tasks and table cells. Dark greys carry body, hint and disabled text.

## Typography

Arial with Helvetica and sans-serif fallbacks supplies body copy, headings and controls. The frontmatter defines the primary hierarchy. Labels, table headings and current navigation links are bold. Body paragraphs have a maximum measure of 75ch. Footer copy is 14px; tables nested inside detail tables use 14px. The site title reduces to 25px at the mobile breakpoint. Table values use tabular numerals. No custom fonts are loaded.

## Layout

Header, navigation, main and footer share a centred maximum width of 1100px. Main content has 20px vertical and 24px horizontal padding and a minimum height of 65vh. The sign-in form caps at 420px; individual fields cap at 480px. Service operations stack vertically and end in thin dividers.

At viewport widths of 600px or less, horizontal page padding becomes 16px. Navigation wraps naturally, with an 18px horizontal and 10px vertical gap. Tables inside scrollable response regions retain a 600px minimum width; their containing region scrolls horizontally. Table cell padding reduces from 8px 10px to 7px on small screens.

## Elevation & Depth

The interface is flat. Borders and pale grey fills establish grouping. There are no shadows, gradients, animations or transitions.

## Shapes

Inputs and buttons have square corners and thin grey borders. Tables collapse their borders. The header uses a thicker navy bottom rule; task and account groups use single grey dividers. There are no decorative cards or imagery.

## Components

**Buttons:** Standard grey action buttons with body typography. Hover darkens the fill. Busy actions disable their button, show waiting text and use a waiting cursor.

**Fields:** Bold labels sit above full-width inputs and selects. Hints sit below with a small gap. Required fields use native validation. Text, date, local date/time and file inputs retain native browser behaviors. Selects share the input border, fill, square corners, padding and focus outline. Native checkboxes use automatic width and a 6px right margin beside their labels. Application form subheadings have a 22px top margin.

**Navigation:** Underlined links wrap across lines. The current page is bold navy and carries `aria-current`. A skip link becomes visible on keyboard focus.

**Tables:** Thin bordered cells, pale grey column headings and left-aligned content. Nested objects use key/value detail tables. Record arrays use horizontally scrollable, keyboard-focusable regions. Empty arrays display a plain message.

**Feedback:** Task errors use bold red text and alert semantics. Responses appear below their operation in a status region and show actual backend values.

All links, buttons, inputs, selects and scrollable record regions receive a 3px blue focus outline with 3px offset on keyboard focus.

## Do's and Don'ts

### Do:
- **Do** use labelled forms, text links and bordered tables.
- **Do** preserve visible keyboard focus and readable task-local errors.
- **Do** keep navigation and forms usable on narrow screens.

### Don't:
- **Don't** introduce decorative dashboards, cards, icons or marketing copy.
- **Don't** add motion, gradients, shadows, imagery or custom fonts.
- **Don't** replace backend responses with invented success data.
