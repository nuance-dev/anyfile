<!DOCTYPE html>
<html lang="$ContentLocale">
<head>
    <% base_tag %>
    <title>$Title &raquo; $SiteConfig.Title</title>
    $MetaTags(false)
    <% require themedCSS('layout') %>
</head>
<body class="$ClassName.ShortName">
    <nav>
        <ul>
            <% loop $Menu(1) %>
                <li class="$LinkingMode"><a href="$Link">$MenuTitle.XML</a></li>
            <% end_loop %>
        </ul>
    </nav>

    <main>
        <h1>$Title</h1>
        $Content
        <% if $Children.Exists && $ShowChildren %>
            <% loop $Children.Sort('Created', 'DESC').Limit(5) %>
                <p>$Pos. <a href="$Link">$Title</a> $Created.Nice</p>
            <% end_loop %>
        <% else_if $Form %>
            $Form
        <% end_if %>
    </main>
    <% include Footer %>
</body>
</html>
