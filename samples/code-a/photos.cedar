// Friends may look at the holiday album.
permit (
    principal in Group::"friends",
    action in [Action::"view", Action::"comment"],
    resource in Album::"holidays"
);

// Everyone may do anything with their own photos.
permit (principal, action, resource is Photo)
when { resource.owner == principal };

// Private stays private, whoever asks.
@id("private-photos")
forbid (principal, action, resource)
when { resource.private }
unless { resource.owner == principal && context.mfa };
