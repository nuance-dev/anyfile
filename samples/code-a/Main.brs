' The front door of a Roku channel
sub Main(args as Dynamic)
    screen = CreateObject("roSGScreen")
    port = CreateObject("roMessagePort")
    screen.setMessagePort(port)

    scene = screen.CreateScene("HomeScene")
    screen.show()

    if args.contentId <> invalid then
        scene.deepLink = { id: args.contentId, type: args.mediaType }
    end if

    while true
        msg = wait(0, port)
        if type(msg) = "roSGScreenEvent" then
            if msg.isScreenClosed() then return
        end if
    end while
end sub

function Pad(n as Integer) as String
    text = n.toStr()
    if len(text) < 2 then text = "0" + text
    return text
end function
