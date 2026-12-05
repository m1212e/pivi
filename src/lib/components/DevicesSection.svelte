<script lang="ts">
	// The Controllers settings section: the gamepads the kiosk's browser sees,
	// and the Bluetooth devices that pair the controllers. Everything works
	// with the remote alone: focus with the trackpad, press to act.
	import GamepadList from './devices/GamepadList.svelte';
	import BluetoothPanel from './devices/BluetoothPanel.svelte';
</script>

<div class="flex flex-col gap-6">
	<GamepadList />
	<BluetoothPanel />
</div>
