{* The basket, on every page *}
{extends file="layout.tpl"}

{block name="title"}{$shop.name|escape} - Basket{/block}

{block name="main"}
  {if $items|@count > 0}
    <table>
      {foreach $items as $item}
        <tr class="{cycle values="odd,even"}">
          <td>{$item.name|truncate:40:"…"|escape}</td>
          <td>{$item.count}</td>
          <td>{$item.price|string_format:"%.2f"} {$currency}</td>
        </tr>
        {if $item@last}
          <tr><th colspan="2">Total</th><th>{$total|string_format:"%.2f"}</th></tr>
        {/if}
      {/foreach}
    </table>
    {include file="checkout-button.tpl" label="Pay"}
  {else}
    <p>Your basket is empty.</p>
  {/if}
{/block}
