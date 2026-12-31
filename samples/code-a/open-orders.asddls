@AbapCatalog.sqlViewName: 'ZOPENORD'
@AccessControl.authorizationCheck: #CHECK
@EndUserText.label: 'Orders not yet delivered'
define view Z_Open_Orders
  as select from vbak as Orders
  association [0..*] to vbap as _Items on Orders.vbeln = _Items.vbeln
{
  key Orders.vbeln as OrderNumber,
      Orders.erdat as CreatedOn,
      Orders.kunnr as Customer,
      Orders.netwr as NetValue,
      _Items
}
where Orders.gbstk <> 'C'
