@description('Where everything lives')
param location string = resourceGroup().location

@allowed(['dev', 'prod'])
param stage string = 'dev'

var name = 'site-${uniqueString(resourceGroup().id)}'

resource plan 'Microsoft.Web/serverfarms@2023-12-01' = {
  name: '${name}-plan'
  location: location
  sku: {
    name: stage == 'prod' ? 'P1v3' : 'F1'
  }
}

resource site 'Microsoft.Web/sites@2023-12-01' = {
  name: name
  location: location
  properties: {
    serverFarmId: plan.id
    httpsOnly: true
    siteConfig: {
      minTlsVersion: '1.2'
    }
  }
}

output url string = 'https://${site.properties.defaultHostName}'
