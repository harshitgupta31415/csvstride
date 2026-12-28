export const config={
  "slug": "csvstride",
  "fields": [
    {
      "id": "doc",
      "label": "Source table",
      "value": "id,city,units\n001,\"Paris, FR\",5\n002,Tokyo,7\n003,Tokyo,8",
      "kind": "text",
      "rows": 6
    },
    {
      "id": "delimiter",
      "label": "Input separator",
      "value": ",",
      "kind": "select",
      "options": [
        [
          ",",
          "Comma"
        ],
        [
          "\t",
          "Tab"
        ],
        [
          ";",
          "Semicolon"
        ],
        [
          "|",
          "Pipe"
        ]
      ]
    },
    {
      "id": "cols",
      "label": "Selected fields · one per line",
      "value": "units\nid",
      "kind": "text",
      "rows": 2
    },
    {
      "id": "filter",
      "label": "Filter field · optional",
      "value": "city",
      "kind": "line"
    },
    {
      "id": "match",
      "label": "Exact value",
      "value": "Tokyo",
      "kind": "line"
    },
    {
      "id": "out",
      "label": "Export separator",
      "value": ",",
      "kind": "select",
      "options": [
        [
          ",",
          "Comma"
        ],
        [
          "\t",
          "Tab"
        ],
        [
          ";",
          "Semicolon"
        ],
        [
          "|",
          "Pipe"
        ]
      ]
    }
  ]
}
