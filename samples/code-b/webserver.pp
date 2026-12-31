# A web server with one site
class webserver (
  String  $site  = 'example.org',
  Integer $port  = 80,
  Boolean $https = false,
) {
  package { 'nginx':
    ensure => installed,
  }

  file { "/etc/nginx/sites-enabled/${site}":
    ensure  => file,
    mode    => '0644',
    content => epp('webserver/site.epp', { 'site' => $site, 'port' => $port }),
    require => Package['nginx'],
    notify  => Service['nginx'],
  }

  service { 'nginx':
    ensure => running,
    enable => true,
  }

  if $https and $facts['os']['family'] == 'Debian' {
    include webserver::certbot
  }
}

node default {
  class { 'webserver': https => true }
}
