# Who may do what with a document
actor User {}

resource Folder {
  roles = ["reader", "writer"];
  "reader" if "writer";
}

resource Document {
  permissions = ["read", "edit", "delete"];
  roles = ["reader", "writer", "owner"];
  relations = { folder: Folder };

  "read"   if "reader";
  "edit"   if "writer";
  "delete" if "owner";

  "reader" if "writer";
  "writer" if "owner";
  "reader" if "reader" on "folder";
}

allow(user: User, "read", doc: Document) if
  doc.is_public;
