// Counts the web traffic that passes through a machine.
define($DEV eth0);

in  :: FromDevice($DEV);
out :: Queue(1024) -> ToDevice($DEV);

kind :: Classifier(12/0806,       // ARP
                   12/0800,       // IP
                   -);

web  :: Counter;
rest :: Counter;

in -> kind;
kind[0] -> out;
kind[1] -> Strip(14)
        -> CheckIPHeader
        -> ports :: IPClassifier(tcp port 80 or 443, -);
ports[0] -> web  -> Unstrip(14) -> out;
ports[1] -> rest -> Unstrip(14) -> out;
kind[2] -> Discard;

Script(wait 10, print "web $(web.count), rest $(rest.count)", loop);
